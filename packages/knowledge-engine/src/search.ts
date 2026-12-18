import { KnowledgeItem, KnowledgeChunk, KnowledgeSearchResult, KnowledgeSearchFilters } from './types';
import { VerbDatabase } from '@verb/database';
import { KnowledgeEmbeddingEngine } from './embedding';
import crypto from 'node:crypto';

export class KnowledgeSearchEngine {
  private db: VerbDatabase;
  private embeddingEngine: KnowledgeEmbeddingEngine | null = null;

  constructor(db: VerbDatabase, embeddingEngine?: KnowledgeEmbeddingEngine) {
    this.db = db;
    if (embeddingEngine) this.embeddingEngine = embeddingEngine;
  }

  private async getEmbeddingEngine(): Promise<KnowledgeEmbeddingEngine> {
    if (!this.embeddingEngine) {
      // @ts-ignore - dynamic access to model manager
      const modelManager = (this.db as any).modelManager;
      if (modelManager) {
        const embedding = await modelManager.getEmbeddingEngine();
        this.embeddingEngine = embedding;
      }
    }
    return this.embeddingEngine!;
  }

  private async getQueryEmbedding(query: string): Promise<number[] | null> {
    const engine = await this.getEmbeddingEngine();
    if (!engine) return null;
    try {
      const result = await engine.generateEmbedding(query, crypto.randomUUID());
      return result.vector;
    } catch {
      return null;
    }
  }

  /** Reciprocal Rank Fusion - combine keyword and semantic ranks */
  private reciprocalRankFusion(keywordResults: KnowledgeSearchResult[], semanticResults: KnowledgeSearchResult[], k: number = 60): KnowledgeSearchResult[] {
    // Score each result by RRF: 1/(k + rank)
    const fusedScores = new Map<string, number>();
    const resultMeta = new Map<string, KnowledgeSearchResult>();

    // Process keyword results (rank starting at 1)
    keywordResults.forEach((result, rank) => {
      const key = result.item.id;
      const current = fusedScores.get(key) ?? 0;
      fusedScores.set(key, current + 1 / (k + rank + 1));
      if (!resultMeta.has(key)) resultMeta.set(key, result);
    });

    // Process semantic results (rank starting at 1)
    semanticResults.forEach((result, rank) => {
      const key = result.item.id;
      const current = fusedScores.get(key) ?? 0;
      fusedScores.set(key, current + 1 / (k + rank + 1));
      if (!resultMeta.has(key)) resultMeta.set(key, result);
    });

    // Sort by fused score descending
    const fused: Array<{ result: KnowledgeSearchResult; score: number }> = [];
    resultMeta.forEach((result, key) => {
      fused.push({ result, score: fusedScores.get(key) ?? 0 });
    });
    fused.sort((a, b) => b.score - a.score);

    // Return top results with fused scores
    return fused.slice(0, 50).map(f => ({
      ...f.result,
      score: f.score,
      routeKind: 'hybrid'
    } as KnowledgeSearchResult));
  }

  async searchKeywords(filters: KnowledgeSearchFilters, limit: number = 50): Promise<KnowledgeSearchResult[]> {
    const profileId = filters.profileId || '';
    const clauses: string[] = ['ki.profile_id = ?'];
    const params: any[] = [profileId];

    if (filters.itemTypes && filters.itemTypes.length > 0) {
      const typePlaceholders = filters.itemTypes.map(() => '?').join(', ');
      clauses.push(`ki.item_type IN (${typePlaceholders})`);
      filters.itemTypes.forEach(() => params.push(''));
    }

    if (filters.tags && filters.tags.length > 0) {
      clauses.push('EXISTS (SELECT 1 FROM json_each(ki.tags) AS tag WHERE tag.value = ?)');
      filters.tags.forEach(() => params.push(''));
    }

    if (filters.collectionIds && filters.collectionIds.length > 0) {
      const placeholders = filters.collectionIds.map(() => '?').join(', ');
      clauses.push(`EXISTS (SELECT 1 FROM knowledge_collection_items AS ci WHERE ci.collection_id IN (${placeholders}) AND ci.item_id = ki.id)`);
      filters.collectionIds.forEach(() => params.push(''));
    }

    if (filters.favorite !== undefined) {
      clauses.push('ki.favorite = ?');
      params.push(filters.favorite ? 1 : 0);
    }

    if (filters.archived !== undefined) {
      clauses.push('ki.archived = ?');
      params.push(filters.archived ? 1 : 0);
    }

    if (filters.dateFrom !== undefined) {
      clauses.push('ki.created_at >= ?');
      params.push(filters.dateFrom);
    }
    if (filters.dateTo !== undefined) {
      clauses.push('ki.created_at <= ?');
      params.push(filters.dateTo);
    }

    const whereClause = clauses.join(' AND ');
    const stmt = this.db.db.prepare(`
      SELECT ki.*, ki.rowid as item_rowid
      FROM knowledge_items ki
      WHERE ${whereClause}
      ORDER BY ki.created_at DESC
      LIMIT ?
    `);
    const rows: any[] = stmt.all(...params, limit) || [];

    return rows.map((row: any) => {
      const item: KnowledgeItem = {
        id: row.id,
        profileId: row.profile_id,
        itemType: row.item_type,
        title: row.title,
        transcript: row.transcript,
        sourceUrl: row.source_url,
        sourceTitle: row.source_title,
        collectionIds: JSON.parse(row.collection_ids),
        tags: JSON.parse(row.tags),
        favorite: Boolean(row.favorite),
        archived: Boolean(row.archived),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        metadata: JSON.parse(row.metadata_json)
      };

      const chunks: KnowledgeChunk[] = [];
      if (item.itemType === 'pdf' || item.itemType === 'webpage') {
        const chunkStmt = this.db.db.prepare('SELECT * FROM knowledge_chunks WHERE document_id IN (SELECT id FROM knowledge_documents WHERE item_id = ?)');
        const chunkRows: any[] = chunkStmt.all(row.id) || [];
        chunkRows.forEach((c: any) => {
          chunks.push({
            id: c.id,
            documentId: c.documentId,
            chunkIndex: c.chunkIndex,
            text: c.text,
            pageNumber: c.pageNumber,
            charOffset: c.charOffset,
            charLength: c.charLength,
            hash: c.hash,
            embeddingId: c.embeddingId,
            metadata: JSON.parse(c.metadata_json)
          });
        });
      }

      return { item, chunks, score: 0, routeKind: 'keyword' } as KnowledgeSearchResult;
    });
  }

  async searchSemantic(query: string, filters: KnowledgeSearchFilters, limit: number = 50): Promise<KnowledgeSearchResult[]> {
    const queryEmbedding = await this.getQueryEmbedding(query);
    if (!queryEmbedding) {
      // Fall back to keyword-only search when embeddings unavailable
      return this.searchKeywords(filters, limit);
    }

    // Search chunks with vector similarity using sqlite-vec or stored comparisons
    // For now, use a simplified approach: find documents and score by content match
    const profileId = filters.profileId || '';

    const clauses: string[] = ['ki.profile_id = ?'];
    const params: any[] = [profileId];

    if (filters.itemTypes && filters.itemTypes.length > 0) {
      const typePlaceholders = filters.itemTypes.map(() => '?').join(', ');
      clauses.push(`ki.item_type IN (${typePlaceholders})`);
      filters.itemTypes.forEach(() => params.push(''));
    }

    if (filters.tags && filters.tags.length > 0) {
      clauses.push('EXISTS (SELECT 1 FROM json_each(ki.tags) AS tag WHERE tag.value = ?)');
      filters.tags.forEach(() => params.push(''));
    }

    if (filters.collectionIds && filters.collectionIds.length > 0) {
      const placeholders = filters.collectionIds.map(() => '?').join(', ');
      clauses.push(`EXISTS (SELECT 1 FROM knowledge_collection_items AS ci WHERE ci.collection_id IN (${placeholders}) AND ci.item_id = ki.id)`);
      filters.collectionIds.forEach(() => params.push(''));
    }

    const whereClause = clauses.join(' AND ');
    const stmt = this.db.db.prepare(`
      SELECT ki.*, ki.rowid as item_rowid
      FROM knowledge_items ki
      WHERE ${whereClause}
    `);
    const rows: any[] = stmt.all(...params) || [];

    // Score results based on text content match with query
    const scored: Array<{ item: KnowledgeItem; chunks: KnowledgeChunk[]; score: number }> = [];

    for (const row of rows) {
      const item: KnowledgeItem = {
        id: row.id,
        profileId: row.profile_id,
        itemType: row.item_type,
        title: row.title,
        transcript: row.transcript,
        sourceUrl: row.source_url,
        sourceTitle: row.source_title,
        collectionIds: JSON.parse(row.collection_ids),
        tags: JSON.parse(row.tags),
        favorite: Boolean(row.favorite),
        archived: Boolean(row.archived),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        metadata: JSON.parse(row.metadata_json)
      };

      const chunks: KnowledgeChunk[] = [];
      if (item.itemType === 'pdf' || item.itemType === 'webpage') {
        const chunkStmt = this.db.db.prepare('SELECT * FROM knowledge_chunks WHERE document_id IN (SELECT id FROM knowledge_documents WHERE item_id = ?)');
        const chunkRows: any[] = chunkStmt.all(row.id) || [];
        chunkRows.forEach((c: any) => {
          chunks.push({
            id: c.id,
            documentId: c.documentId,
            chunkIndex: c.chunkIndex,
            text: c.text,
            pageNumber: c.pageNumber,
            charOffset: c.charOffset,
            charLength: c.charLength,
            hash: c.hash,
            embeddingId: c.embeddingId,
            metadata: JSON.parse(c.metadata_json)
          });
        });
      }

      // Simple relevance scoring based on title/ content containing query terms
      const score = this.computeRelevanceScore(query, item.title || '', item.transcript || '', chunks);
      if (score > 0) {
        scored.push({ item, chunks, score });
      }
    }

    // Sort by score descending and return top results
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map(s => ({
      item: s.item,
      chunks: s.chunks,
      score: s.score,
      routeKind: 'semantic'
    } as KnowledgeSearchResult));
  }

  private computeRelevanceScore(query: string, title: string, content: string, chunks: KnowledgeChunk[]): number {
    const queryLower = query.toLowerCase();
    let score = 0;

    // Score title matches heavily
    const titleLower = title.toLowerCase();
    if (titleLower.includes(queryLower)) {
      score += 10;
    }
    // Score content matches
    if (content.toLowerCase().includes(queryLower)) {
      score += 5;
    }
    // Score chunk text matches
    for (const chunk of chunks) {
      const chunkLower = chunk.text.toLowerCase();
      if (chunkLower.includes(queryLower)) {
        score += 3;
      }
    }

    return Math.max(0, score);
  }

  async searchHybrid(query: string, filters: KnowledgeSearchFilters, limit: number = 50): Promise<KnowledgeSearchResult[]> {
    // Run both keyword and semantic searches in parallel
    const [keywordResults, semanticResults] = await Promise.all([
      this.searchKeywords(filters, limit),
      this.searchSemantic(query, filters, limit)
    ]);

    // Fuse results using Reciprocal Rank Fusion
    return this.reciprocalRankFusion(keywordResults, semanticResults, 60);
  }

  async getResultDetails(resultId: string): Promise<KnowledgeSearchResult | null> {
    // Try to find the result in any of the search indexes
    // First check keyword results
    // @ts-ignore - dynamic access
    const keywordResults = await this.searchKeywords({ profileId: '' }, 1000);
    const kwMatch = keywordResults.find(r => r.item.id === resultId);
    if (kwMatch) return kwMatch;

    // Check semantic results
    // @ts-ignore - dynamic access
    const semanticResults = await this.searchSemantic('', { profileId: '' }, 1000);
    const smMatch = semanticResults.find(r => r.item.id === resultId);
    if (smMatch) return smMatch;

    return null;
  }
}
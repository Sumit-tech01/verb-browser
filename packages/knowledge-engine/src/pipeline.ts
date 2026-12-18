import { KnowledgeItem, KnowledgeSearchResult, KnowledgeSearchFilters } from './types';
import { KnowledgeDocument, KnowledgeChunk, KnowledgeCollection } from './types';
import { VerbDatabase } from '@verb/database';

export class KnowledgeIngestionPipeline {
  private db: VerbDatabase;

  constructor(db: VerbDatabase) {
    this.db = db;
  }

  private runSql(sql: string, params: any[] = []): any {
    return this.db.db.prepare(sql).run(...params);
  }

  private querySql(sql: string, params: any[] = []): any[] {
    return this.db.db.prepare(sql).all(...params) || [];
  }

  async authorizeAndExtract(itemId: string, rawUrl: string, profileId: string): Promise<KnowledgeItem | null> {
    const existing: any[] = this.querySql('SELECT id FROM knowledge_items WHERE id = ? AND profile_id = ?', [itemId, profileId]);
    if (existing.length > 0) {
      return this.getItem(itemId);
    }

    this.runSql(`
      INSERT INTO knowledge_items (id, profile_id, item_type, title, source_url, source_title, collection_ids, tags, favorite, archived, created_at, updated_at, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [itemId, profileId, 'webpage', rawUrl, rawUrl, rawUrl, '[]', '[]', 0, 0, Date.now(), Date.now(), '{}']);

    return this.getItem(itemId);
  }

  async saveKnowledgeItem(item: KnowledgeItem, document?: KnowledgeDocument, chunks?: KnowledgeChunk[]): Promise<void> {
    this.runSql(`
      INSERT INTO knowledge_items (id, profile_id, item_type, title, source_url, source_title, collection_ids, tags, favorite, archived, created_at, updated_at, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [item.id, item.profileId, item.itemType, item.title, item.sourceUrl || '', item.sourceTitle || '',
      JSON.stringify(item.collectionIds), JSON.stringify(item.tags), item.favorite ? 1 : 0, item.archived ? 1 : 0, item.createdAt, item.updatedAt, JSON.stringify(item.metadata)]);

    if (document) {
      this.runSql(`
        INSERT INTO knowledge_documents (id, profile_id, item_id, source_url, title, page_count, extraction_status, text_content, extracted_at, content_hash, metadata_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [document.id, document.profileId, document.itemId, document.sourceUrl, document.title, document.pageCount,
        document.extractionStatus, document.textContent, document.extractedAt, document.contentHash, JSON.stringify(document.metadata)]);
    }

    if (chunks) {
      for (const chunk of chunks) {
        this.runSql(`
          INSERT INTO knowledge_chunks (id, document_id, chunk_index, text, page_number, char_offset, char_length, hash, embedding_id, metadata_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [chunk.id, chunk.documentId, chunk.chunkIndex, chunk.text, chunk.pageNumber, chunk.charOffset, chunk.charLength,
          chunk.hash, chunk.embeddingId, JSON.stringify(chunk.metadata)]);
      }
    }
  }

  async search(filters: KnowledgeSearchFilters, limit: number = 50): Promise<KnowledgeSearchResult[]> {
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
    const rows: any[] = this.querySql(`SELECT ki.*, ki.rowid as item_rowid FROM knowledge_items ki WHERE ${whereClause} ORDER BY ki.created_at DESC LIMIT ?`, [...params, limit]);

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
        const chunkRows: any[] = this.querySql('SELECT * FROM knowledge_chunks WHERE document_id IN (SELECT id FROM knowledge_documents WHERE item_id = ?)', [row.id]);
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

      return { item, chunks, score: 0, routeKind: 'keyword' };
    });
  }

  async getItem(id: string): Promise<KnowledgeItem | null> {
    const rows: any[] = this.querySql('SELECT * FROM knowledge_items WHERE id = ?', [id]);
    if (rows.length === 0) return null;

    const row = rows[0];
    return {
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
  }

  async listCollections(profileId: string): Promise<KnowledgeCollection[]> {
    const rows: any[] = this.querySql('SELECT * FROM knowledge_collections WHERE profile_id = ? ORDER BY created_at DESC', [profileId]);
    return (rows || []).map((row: any) => ({
      id: row.id,
      profileId: row.profile_id,
      name: row.name,
      description: row.description,
      itemIds: JSON.parse(row.item_ids),
      tagIds: JSON.parse(row.tag_ids),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }));
  }
}

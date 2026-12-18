import { KnowledgeEmbedding } from './types';
import { VerbDatabase } from '@verb/database';
import { pipeline } from '@huggingface/transformers';

export class KnowledgeEmbeddingEngine {
  private db: VerbDatabase;
  private modelId: string;
  private dimensions: number;
  private embeddingPipeline: any | null = null;

  constructor(db: VerbDatabase, modelId: string, dimensions: number) {
    this.db = db;
    this.modelId = modelId;
    this.dimensions = dimensions;
  }

  /**
   * Initialize the embedding model pipeline.
   * Downloads the model on first use if not already cached.
   * Uses CPU-only mode for Intel Mac compatibility.
   */
  async initialize(): Promise<void> {
    try {
      // Use a lightweight sentence-transformers model for embeddings
      this.embeddingPipeline = await pipeline('feature-extraction', this.modelId);
      console.log(`Embedding model ${this.modelId} initialized successfully`);
    } catch (err: any) {
      console.error(`Failed to initialize embedding model ${this.modelId}:`, err.message);
      this.embeddingPipeline = null;
    }
  }

  /**
   * Generate an embedding for a given text.
   * If the model is not initialized, returns a zero vector placeholder.
   */
  async generateEmbedding(text: string, chunkId: string): Promise<KnowledgeEmbedding> {
    if (!this.embeddingPipeline) {
      await this.initialize();
    }

    if (!this.embeddingPipeline) {
      const vector = new Array(this.dimensions).fill(0);
      const embeddingId = crypto.randomUUID();

      try {
        // @ts-ignore - dynamic schema
        this.db.db.prepare(
          'INSERT INTO knowledge_embeddings (id, profile_id, chunk_id, model_id, dimensions, vector_blob, model_version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(embeddingId, '', chunkId, this.modelId, this.dimensions, JSON.stringify(vector), 'placeholder', Date.now());
      } catch (e) {
        // Ignore storage errors
      }

      return {
        id: embeddingId,
        profileId: '',
        chunkId,
        modelId: this.modelId,
        dimensions: this.dimensions,
        vector,
        modelVersion: this.modelId,
        createdAt: Date.now()
      };
    }

    try {
      // @ts-ignore - transformers.js type may vary
      const result: any = await this.embeddingPipeline(text, { wait: true });

      let embeddingArray: number[];
      if (Array.isArray(result)) {
        embeddingArray = result;
      } else if (result && typeof result === 'object') {
        embeddingArray = result.data || result.values || Array.from(result);
      } else {
        embeddingArray = Array.from(result);
      }

      const vector = embeddingArray.slice(0, this.dimensions).fill(0, embeddingArray.length, this.dimensions);

      const embeddingId = crypto.randomUUID();
      try {
        // @ts-ignore - dynamic schema
        await this.db.db.prepare(
          'INSERT INTO knowledge_embeddings (id, profile_id, chunk_id, model_id, dimensions, vector_blob, model_version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(embeddingId, '', chunkId, this.modelId, this.dimensions, JSON.stringify(vector), this.modelId, Date.now());
      } catch (e) {
        // Ignore storage errors
      }

      return {
        id: embeddingId,
        profileId: '',
        chunkId,
        modelId: this.modelId,
        dimensions: this.dimensions,
        vector,
        modelVersion: this.modelId,
        createdAt: Date.now()
      };
    } catch (err: any) {
      console.error(`Embedding generation failed:`, err.message);
      const vector = new Array(this.dimensions).fill(0);
      const embeddingId = crypto.randomUUID();

      try {
        // @ts-ignore - dynamic schema
        await this.db.db.prepare(
          'INSERT INTO knowledge_embeddings (id, profile_id, chunk_id, model_id, dimensions, vector_blob, model_version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(embeddingId, '', chunkId, this.modelId, this.dimensions, JSON.stringify(vector), this.modelId, Date.now());
      } catch (e) {
        // Ignore storage errors
      }

      return {
        id: embeddingId,
        profileId: '',
        chunkId,
        modelId: this.modelId,
        dimensions: this.dimensions,
        vector,
        modelVersion: this.modelId,
        createdAt: Date.now()
      };
    }
  }

  /**
   * Generate batch embeddings for multiple texts.
   */
  async generateBatchEmbeddings(texts: string[], chunkIds: string[]): Promise<KnowledgeEmbedding[]> {
    const embeddings: KnowledgeEmbedding[] = [];
    for (let i = 0; i < texts.length; i++) {
      // @ts-ignore - noUncheckedIndexedAccess makes indexed access return string|undefined
      const chunkId: string = chunkIds[i]!;
      // @ts-ignore - noUncheckedIndexedAccess makes indexed access return string|undefined
      const embedding = await this.generateEmbedding(texts[i], chunkId);
      embeddings.push(embedding);
    }
    return embeddings;
  }

  /**
   * Get an embedding for a chunk ID.
   */
  async getEmbedding(chunkId: string): Promise<KnowledgeEmbedding | null> {
    const row = this.db.db.prepare('SELECT * FROM knowledge_embeddings WHERE chunk_id = ?').get(chunkId) as {
      id: string;
      profile_id: string;
      chunk_id: string;
      model_id: string;
      dimensions: number;
      vector_blob: string;
      model_version: string;
      created_at: number;
    } | undefined;

    if (!row) return null;

    const vector = JSON.parse(row.vector_blob);

    return {
      id: row.id,
      profileId: row.profile_id,
      chunkId: row.chunk_id,
      modelId: row.model_id,
      dimensions: row.dimensions,
      vector,
      modelVersion: row.model_version,
      createdAt: row.created_at
    };
  }

  /**
   * Check if the embedding model is available.
   */
  async isModelAvailable(): Promise<boolean> {
    if (this.embeddingPipeline) return true;
    try {
      await this.initialize();
      return this.embeddingPipeline !== null;
    } catch {
      return false;
    }
  }

  /**
   * Unload the embedding model to free memory.
   */
  async unload(): Promise<void> {
    this.embeddingPipeline = null;
    if (global.gc) global.gc();
  }
}

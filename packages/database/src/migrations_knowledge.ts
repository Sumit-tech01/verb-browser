import type { DatabaseSync } from 'node:sqlite';

export interface KnowledgeMigration {
  version: number;
  name: string;
  upSql: string;
  downSql: string;
}

export const KNOWLEDGE_MIGRATIONS: KnowledgeMigration[] = [
  {
    version: 7,
    name: '007_knowledge_engine',
    upSql: `
      CREATE TABLE IF NOT EXISTS knowledge_items (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        item_type TEXT NOT NULL,
        title TEXT NOT NULL,
        transcript TEXT,
        source_url TEXT,
        source_title TEXT,
        collection_ids TEXT NOT NULL DEFAULT '[]',
        tags TEXT NOT NULL DEFAULT '[]',
        favorite INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS knowledge_documents (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL REFERENCES knowledge_items(id) ON DELETE CASCADE,
        source_url TEXT NOT NULL,
        title TEXT NOT NULL,
        page_count INTEGER,
        extraction_status TEXT NOT NULL DEFAULT 'pending',
        text_content TEXT,
        extracted_at INTEGER,
        content_hash TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS knowledge_chunks (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
        chunk_index INTEGER NOT NULL,
        text TEXT NOT NULL,
        page_number INTEGER,
        char_offset INTEGER NOT NULL,
        char_length INTEGER NOT NULL,
        hash TEXT NOT NULL,
        embedding_id TEXT REFERENCES knowledge_embeddings(id) ON DELETE SET NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS knowledge_embeddings (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        chunk_id TEXT NOT NULL REFERENCES knowledge_chunks(id) ON DELETE CASCADE,
        model_id TEXT NOT NULL,
        dimensions INTEGER NOT NULL,
        vector_blob TEXT NOT NULL,
        model_version TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS knowledge_collections (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT,
        item_ids TEXT NOT NULL DEFAULT '[]',
        tag_ids TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS knowledge_collection_items (
        id TEXT PRIMARY KEY,
        collection_id TEXT NOT NULL REFERENCES knowledge_collections(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL REFERENCES knowledge_items(id) ON DELETE CASCADE,
        added_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS knowledge_tags (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        name TEXT NOT NULL UNIQUE,
        color TEXT NOT NULL DEFAULT '#A3E635',
        item_count INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS ingestion_jobs (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        source_url TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        item_count INTEGER NOT NULL DEFAULT 0,
        started_at INTEGER,
        completed_at INTEGER,
        error_message TEXT
      );

      CREATE TABLE IF NOT EXISTS indexing_jobs (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        job_type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        progress INTEGER NOT NULL DEFAULT 0,
        total_items INTEGER NOT NULL DEFAULT 0,
        started_at INTEGER,
        completed_at INTEGER,
        error_message TEXT
      );

      CREATE TABLE IF NOT EXISTS knowledge_settings (
        profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
        auto_extract INTEGER NOT NULL DEFAULT 0,
        auto_chunk INTEGER NOT NULL DEFAULT 1,
        chunk_size INTEGER NOT NULL DEFAULT 512,
        chunk_overlap INTEGER NOT NULL DEFAULT 64,
        embedding_model_id TEXT REFERENCES installed_voice_models(model_id),
        embedding_dimensions INTEGER NOT NULL DEFAULT 768,
        fts5_enabled INTEGER NOT NULL DEFAULT 1,
        semantic_search_enabled INTEGER NOT NULL DEFAULT 1,
        retention_days INTEGER NOT NULL DEFAULT 365
      );
    `,
    downSql: `
      DROP TABLE IF EXISTS knowledge_settings;
      DROP TABLE IF EXISTS indexing_jobs;
      DROP TABLE IF EXISTS ingestion_jobs;
      DROP TABLE IF EXISTS knowledge_tags;
      DROP TABLE IF EXISTS knowledge_collection_items;
      DROP TABLE IF EXISTS knowledge_collections;
      DROP TABLE IF EXISTS knowledge_embeddings;
      DROP TABLE IF EXISTS knowledge_chunks;
      DROP TABLE IF EXISTS knowledge_documents;
      DROP TABLE IF EXISTS knowledge_items;
    `
  }
];

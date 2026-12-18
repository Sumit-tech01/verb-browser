export interface KnowledgeItem {
  id: string;
  profileId: string;
  itemType: 'webpage' | 'pdf' | 'text' | 'voice_note' | 'ai_conversation' | 'research_summary' | 'bookmark' | 'research_collection';
  title: string;
  transcript?: string;
  sourceUrl?: string;
  sourceTitle?: string;
  collectionIds: string[];
  tags: string[];
  favorite: boolean;
  archived: boolean;
  createdAt: number;
  updatedAt: number;
  metadata: Record<string, unknown>;
}

export interface KnowledgeDocument {
  id: string;
  profileId: string;
  itemId: string;
  sourceUrl: string;
  title: string;
  pageCount?: number;
  extractionStatus: 'pending' | 'extracting' | 'extracted' | 'failed' | 'scanned_no_text';
  textContent?: string;
  extractedAt?: number;
  contentHash: string;
  metadata: Record<string, unknown>;
}

export interface KnowledgeChunk {
  id: string;
  documentId: string;
  chunkIndex: number;
  text: string;
  pageNumber?: number;
  charOffset: number;
  charLength: number;
  hash: string;
  embeddingId?: string;
  metadata: Record<string, unknown>;
}

export interface KnowledgeCollection {
  id: string;
  profileId: string;
  name: string;
  description?: string;
  itemIds: string[];
  tagIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface KnowledgeTag {
  id: string;
  profileId: string;
  name: string;
  color: string;
  itemCount: number;
}

export interface KnowledgeEmbedding {
  id: string;
  profileId: string;
  chunkId: string;
  modelId: string;
  dimensions: number;
  vector: number[];
  modelVersion: string;
  createdAt: number;
}

export interface KnowledgeSearchResult {
  item: KnowledgeItem;
  chunks: KnowledgeChunk[];
  score?: number;
  routeKind?: string;
}

export interface KnowledgeSearchFilters {
  itemTypes?: ('webpage' | 'pdf' | 'text' | 'voice_note' | 'ai_conversation' | 'research_summary' | 'bookmark' | 'research_collection')[];
  tags?: string[];
  collectionIds?: string[];
  profileId?: string;
  dateFrom?: number;
  dateTo?: number;
  favorite?: boolean;
  archived?: boolean;
}

export interface KnowledgeSettings {
  profileId: string;
  autoExtract: boolean;
  autoChunk: boolean;
  chunkSize: number;
  chunkOverlap: number;
  embeddingModelId: string | null;
  embeddingDimensions: number;
  fts5Enabled: boolean;
  semanticSearchEnabled: boolean;
  retentionDays: number;
}

export interface MemoryItem {
  id: string;
  profileId: string;
  category: 'preference' | 'interest' | 'instruction' | 'fact' | 'style';
  title: string;
  content: string;
  tags: string[];
  isOptIn: boolean;
  createdAt: number;
  updatedAt: number;
  metadata: Record<string, unknown>;
}

export interface MemorySettings {
  profileId: string;
  enabled: boolean;
  autoStore: boolean;
  retentionDays: number;
  allowedCategories: ('preference' | 'interest' | 'instruction' | 'fact' | 'style')[];
}

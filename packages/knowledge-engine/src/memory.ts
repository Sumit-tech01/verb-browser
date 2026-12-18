import { KnowledgeItem, KnowledgeSearchResult, KnowledgeSearchFilters } from './types';
import { VerbDatabase } from '@verb/database';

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

export class MemoryEngine {
  private db: VerbDatabase;

  constructor(db: VerbDatabase) {
    this.db = db;
  }

  async saveMemory(memory: MemoryItem): Promise<MemoryItem> {
    const existing = this.db.db.prepare(
      'SELECT id FROM memory_items WHERE id = ? AND profile_id = ?'
    ).get(memory.id, memory.profileId);

    if (existing) {
      this.db.db.prepare(
        'UPDATE memory_items SET content = ?, tags = ?, updated_at = ? WHERE id = ? AND profile_id = ?'
      ).run(memory.content, JSON.stringify(memory.tags), Date.now(), memory.id, memory.profileId);
      // Memory exists, getMemory will succeed - use assertion
      return this.getMemory(memory.id) as Promise<MemoryItem>;
    }

    this.db.db.prepare(
      'INSERT INTO memory_items (id, profile_id, category, title, content, tags, is_opt_in, created_at, updated_at, metadata_json)'
      + ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      memory.id,
      memory.profileId,
      memory.category,
      memory.title,
      memory.content,
      JSON.stringify(memory.tags),
      memory.isOptIn ? 1 : 0,
      Date.now(),
      Date.now(),
      '{}'
    );

    return memory;
  }

  async getMemory(id: string): Promise<MemoryItem | null> {
    const row = this.db.db.prepare(
      'SELECT * FROM memory_items WHERE id = ?'
    ).get(id) as {
      id: string;
      profile_id: string;
      category: string;
      title: string;
      content: string;
      tags: string;
      is_opt_in: number;
      created_at: number;
      updated_at: number;
      metadata_json: string;
    } | undefined;

    if (!row) return null;

    return {
      id: row.id,
      profileId: row.profile_id,
      category: row.category as any,
      title: row.title,
      content: row.content,
      tags: JSON.parse(row.tags),
      isOptIn: Boolean(row.is_opt_in),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      metadata: JSON.parse(row.metadata_json)
    };
  }

  async listMemories(
    profileId: string,
    opts?: { category?: string; tag?: string }
  ): Promise<MemoryItem[]> {
    const clauses: string[] = ['profile_id = ?'];
    const params: any[] = [profileId];

    if (opts?.category) {
      clauses.push('category = ?');
      params.push(opts.category);
    }

    if (opts?.tag) {
      clauses.push('EXISTS (SELECT 1 FROM json_each(tags) AS tag WHERE tag.value = ?)');
      params.push(opts.tag);
    }

    const rows = this.db.db.prepare(
      `SELECT * FROM memory_items WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC`
    ).all(...params) as Array<{
      id: string;
      profile_id: string;
      category: string;
      title: string;
      content: string;
      tags: string;
      is_opt_in: number;
      created_at: number;
      updated_at: number;
      metadata_json: string;
    }>;

    return rows.map((row: any) => ({
      id: row.id,
      profileId: row.profile_id,
      category: row.category as any,
      title: row.title,
      content: row.content,
      tags: JSON.parse(row.tags),
      isOptIn: Boolean(row.is_opt_in),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      metadata: JSON.parse(row.metadata_json)
    }));
  }

  async deleteMemory(id: string, profileId: string): Promise<boolean> {
    const row = this.db.db.prepare(
      'SELECT * FROM memory_items WHERE id = ? AND profile_id = ?'
    ).get(id, profileId);

    if (!row) return false;

    this.db.db.prepare('DELETE FROM memory_items WHERE id = ? AND profile_id = ?').run(id, profileId);
    return true;
  }

  async clearAllMemories(profileId: string): Promise<number> {
    const result = this.db.db.prepare(
      'DELETE FROM memory_items WHERE profile_id = ?'
    ).run(profileId);
    return Number(result.changes);
  }

  async getMemorySettings(profileId: string): Promise<MemorySettings | null> {
    const row = this.db.db.prepare(
      'SELECT * FROM memory_settings WHERE profile_id = ?'
    ).get(profileId) as {
      profile_id: string;
      enabled: number;
      auto_store: number;
      retention_days: number;
      allowed_categories: string;
      updated_at: number;
    } | undefined;

    if (!row) {
      this.db.db.prepare(
        'INSERT INTO memory_settings (profile_id, enabled, auto_store, retention_days, allowed_categories, updated_at)'
        + ' VALUES (?, ?, ?, ?, ?)'
      ).run(profileId, 1, 0, 365, JSON.stringify(['preference', 'interest', 'instruction', 'fact', 'style']), Date.now());

      return {
        profileId,
        enabled: true,
        autoStore: false,
        retentionDays: 365,
        allowedCategories: ['preference', 'interest', 'instruction', 'fact', 'style']
      };
    }

    return {
      profileId: row.profile_id,
      enabled: Boolean(row.enabled),
      autoStore: Boolean(row.auto_store),
      retentionDays: row.retention_days,
      allowedCategories: JSON.parse(row.allowed_categories)
    };
  }

  async updateMemorySettings(settings: MemorySettings): Promise<MemorySettings> {
    this.db.db.prepare(
      'INSERT INTO memory_settings (profile_id, enabled, auto_store, retention_days, allowed_categories, updated_at)'
      + ' VALUES (?, ?, ?, ?, ?)'
    ).run(
      settings.profileId,
      settings.enabled ? 1 : 0,
      settings.autoStore ? 1 : 0,
      settings.retentionDays,
      JSON.stringify(settings.allowedCategories),
      Date.now()
    );

    return settings;
  }

  async searchMemories(
    profileId: string,
    query: string,
    opts?: { limit?: number }
  ): Promise<MemoryItem[]> {
    const clauses: string[] = ['profile_id = ?'];
    const params: any[] = [profileId];

    if (query && query.trim()) {
      clauses.push('(title LIKE ? OR content LIKE ?)');
      params.push(`%${query.trim()}%`, `%${query.trim()}%`);
    }

    const limit = opts?.limit ?? 50;
    const stmt = this.db.db.prepare(
      `SELECT * FROM memory_items WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT ?`
    );
    const rows: any[] = stmt.all(limit) || [];

    return rows.map((row: any) => ({
      id: row.id,
      profileId: row.profile_id,
      category: row.category as any,
      title: row.title,
      content: row.content,
      tags: JSON.parse(row.tags),
      isOptIn: Boolean(row.is_opt_in),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      metadata: JSON.parse(row.metadata_json)
    }));
  }
}

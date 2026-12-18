import { KnowledgeDocument, KnowledgeChunk } from './types';
import { VerbDatabase } from '@verb/database';
import crypto from 'node:crypto';
import fs from 'node:fs';

/**
 * KnowledgeDocument extraction status values.
 * - pending: extraction not yet started
 * - extracting: extraction in progress
 * - extracted: text successfully extracted
 * - failed: extraction failed (e.g., scanned PDF, unsupported format)
 * - scanned_no_text: PDF contains no extractable text (scanned image-based)
 */
export type ExtractionStatus = 
  | 'pending'
  | 'extracting' 
  | 'extracted'
  | 'failed'
  | 'scanned_no_text';

export class KnowledgeDocumentProcessor {
  private db: VerbDatabase;

  constructor(db: VerbDatabase) {
    this.db = db;
  }

  /**
   * Process a PDF file and extract text content.
   * 
   * @param filePath Path to the PDF file
   * @param profileId Profile identifier
   * @returns Promise with document and chunks
   * 
   * Note: Full PDF text extraction requires a compatible PDF library.
   * This implementation registers PDFs with 'scanned_no_text' status until
   * a PDF library is integrated. Users can later implement proper text
   * extraction for supported PDF types.
   */
  async processPDF(filePath: string, profileId: string): Promise<{ document: KnowledgeDocument; chunks: KnowledgeChunk[] }> {
    if (!fs.existsSync(filePath)) {
      throw new Error(`PDF file not found: ${filePath}`);
    }

    const fileSize = fs.statSync(filePath).size;
    const MAX_PDF_SIZE = 50 * 1024 * 1024;
    if (fileSize > MAX_PDF_SIZE) {
      throw new Error(`PDF file too large: ${this._formatBytes(fileSize)}. Maximum: ${this._formatBytes(MAX_PDF_SIZE)}`);
    }

    const docId = crypto.randomUUID();
    const itemId = crypto.randomUUID();
    const fileName = this._getFileName(filePath);
    const contentHash = crypto.createHash('sha256').update(filePath).digest('hex');

    // Insert knowledge item - type pdf
    await this.db.db.prepare(`
      INSERT INTO knowledge_items (id, profile_id, item_type, title, source_url, source_title, collection_ids, tags, favorite, archived, created_at, updated_at, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      itemId, profileId, 'pdf', fileName, filePath, fileName, '[]', '[]', 0, 0, Date.now(), Date.now(), '{}'
    );

    // Insert knowledge document - scanned_no_text for PDFs without extractable text
    // Full text extraction would require integrating a PDF text library (e.g., pdfjs-dist).
    // Users should implement proper text extraction for supported PDF types.
    await this.db.db.prepare(`
      INSERT INTO knowledge_documents (id, profile_id, item_id, source_url, title, page_count, extraction_status, text_content, extracted_at, content_hash, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      docId, profileId, itemId, filePath, fileName, 0, 'scanned_no_text', '', Date.now(), contentHash, '{}'
    );

    const chunks: KnowledgeChunk[] = [];

    const document: KnowledgeDocument = {
      id: docId,
      profileId,
      itemId,
      sourceUrl: filePath,
      title: fileName,
      pageCount: 0,
      extractionStatus: 'scanned_no_text',
      textContent: '',
      extractedAt: Date.now(),
      contentHash,
      metadata: {}
    };

    return { document, chunks };
  }

  /**
   * Extract text from a knowledge document.
   */
  async extractText(documentId: string): Promise<string> {
    const row = this.db.db.prepare('SELECT text_content FROM knowledge_documents WHERE id = ?').get(documentId) as { text_content: string | undefined } | undefined;
    return row?.text_content ?? '';
  }

  /**
   * Process a text file (.txt).
   */
  async processTextFile(filePath: string, profileId: string): Promise<{ document: KnowledgeDocument; chunks: KnowledgeChunk[] }> {
    if (!fs.existsSync(filePath)) {
      throw new Error(`Text file not found: ${filePath}`);
    }

    const content = fs.readFileSync(filePath, 'utf-8');
    const fileName = this._getFileName(filePath);
    const docId = crypto.randomUUID();
    const itemId = crypto.randomUUID();
    const contentHash = crypto.createHash('sha256').update(filePath).digest('hex');

    await this.db.db.prepare(`
      INSERT INTO knowledge_items (id, profile_id, item_type, title, source_url, source_title, collection_ids, tags, favorite, archived, created_at, updated_at, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      itemId, profileId, 'text', fileName, filePath, fileName, '[]', '[]', 0, 0, Date.now(), Date.now(), '{}'
    );

    await this.db.db.prepare(`
      INSERT INTO knowledge_documents (id, profile_id, item_id, source_url, title, page_count, extraction_status, text_content, extracted_at, content_hash, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      docId, profileId, itemId, filePath, fileName, 0, 'extracted', content, Date.now(), contentHash, '{}'
    );

    const chunks = this._createChunks(content, docId, profileId, 0);

    const document: KnowledgeDocument = {
      id: docId,
      profileId,
      itemId,
      sourceUrl: filePath,
      title: fileName,
      pageCount: 0,
      extractionStatus: 'extracted',
      textContent: content,
      extractedAt: Date.now(),
      contentHash,
      metadata: {}
    };

    return { document, chunks };
  }

  /**
   * Process a Markdown file.
   */
  async processMarkdownFile(filePath: string, profileId: string): Promise<{ document: KnowledgeDocument; chunks: KnowledgeChunk[] }> {
    if (!fs.existsSync(filePath)) {
      throw new Error(`Markdown file not found: ${filePath}`);
    }

    const content = fs.readFileSync(filePath, 'utf-8');
    const fileName = this._getFileName(filePath);
    const docId = crypto.randomUUID();
    const itemId = crypto.randomUUID();
    const contentHash = crypto.createHash('sha256').update(filePath).digest('hex');

    // Simple markdown -> text extraction (strip markdown syntax)
    let text = content;
    text = text.replace(/^#+\s*/gm, ''); // Headers
    text = text.replace(/\*\*([^*]+)\*\*/g, '$1'); // Bold
    text = text.replace(/\*([^*]+)\*/g, '$1'); // Italic
    text = text.replace(/```[\s\S]*?```/g, ''); // Code blocks
    text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, ''); // Images
    text = text.replace(/\[[^\]]*\]\([^)]*\)/g, ''); // Links

    await this.db.db.prepare(`
      INSERT INTO knowledge_items (id, profile_id, item_type, title, source_url, source_title, collection_ids, tags, favorite, archived, created_at, updated_at, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      itemId, profileId, 'text', fileName, filePath, fileName, '[]', '[]', 0, 0, Date.now(), Date.now(), '{}'
    );

    await this.db.db.prepare(`
      INSERT INTO knowledge_documents (id, profile_id, item_id, source_url, title, page_count, extraction_status, text_content, extracted_at, content_hash, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      docId, profileId, itemId, filePath, fileName, 0, 'extracted', text, Date.now(), contentHash, '{}'
    );

    const chunks = this._createChunks(text, docId, profileId, 0);

    const document: KnowledgeDocument = {
      id: docId,
      profileId,
      itemId,
      sourceUrl: filePath,
      title: fileName,
      pageCount: 0,
      extractionStatus: 'extracted',
      textContent: text,
      extractedAt: Date.now(),
      contentHash,
      metadata: {}
    };

    return { document, chunks };
  }

  /**
   * Create chunks from text using paragraph-aware chunking.
   */
  private _createChunks(text: string, documentId: string, profileId: string, pageCount: number): KnowledgeChunk[] {
    const chunks: KnowledgeChunk[] = [];
    const CHUNK_SIZE = 512;
    const CHUNK_OVERLAP = 64;

    if (!text.trim()) {
      return chunks;
    }

    const paragraphs: string[] = text.split(/\n\s*\n/).filter((p: string) => p.trim().length > 0);
    let currentChunk = '';
    let currentChunkIndex = 0;
    let currentPage = 1;
    let charOffset = 0;
    const totalParagraphs = paragraphs.length;
    const paragraphsPerPage = Math.max(1, Math.floor(totalParagraphs / Math.max(1, pageCount)));

    for (let p = 0; p < paragraphs.length; p++) {
      const paragraph: string = paragraphs[p]!;
      const paragraphLen = paragraph.length;

      if (currentChunk.length + paragraphLen > CHUNK_SIZE && currentChunk.length > 0) {
        chunks.push({
          id: crypto.randomUUID(),
          documentId,
          chunkIndex: currentChunkIndex,
          text: currentChunk.trim(),
          pageNumber: currentPage,
          charOffset: charOffset,
          charLength: currentChunk.length,
          hash: crypto.createHash('sha256').update(currentChunk).digest('hex'),
          metadata: {}
        });

        // Start new chunk with overlap
        const overlapText = currentChunk.slice(-CHUNK_OVERLAP);
        currentChunk = overlapText + paragraph;
        currentChunkIndex++;
        charOffset += currentChunk.length;
      } else {
        currentChunk = currentChunk.length > 0 ? currentChunk + '\n\n' + paragraph : paragraph;
        if (currentChunk.length > 0) {
          charOffset = Math.max(0, currentChunk.length - paragraphLen);
        }
      }

      // Progress to next page proportionally
      if (p > 0 && p % paragraphsPerPage === 0) {
        currentPage = Math.min(currentPage + 1, pageCount);
      }
    }

    // Add final chunk
    if (currentChunk.trim().length > 0) {
      chunks.push({
        id: crypto.randomUUID(),
        documentId,
        chunkIndex: currentChunkIndex,
        text: currentChunk.trim(),
        pageNumber: currentPage,
        charOffset: charOffset,
        charLength: currentChunk.length,
        hash: crypto.createHash('sha256').update(currentChunk).digest('hex'),
        metadata: {}
      });
    }

    return chunks;
  }

  /**
   * Get file name from path.
   */
  private _getFileName(filePath: string): string {
    return filePath.split('/').pop() || 'Untitled';
  }

  /**
   * Format bytes human-readable.
   */
  private _formatBytes(bytes: number): string {
    if (bytes >= 1024 * 1024 * 1024) {
      return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    }
    if (bytes >= 1024 * 1024) {
      return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    }
    return `${bytes} bytes`;
  }
}

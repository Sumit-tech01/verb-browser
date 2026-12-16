import { useMemo, useState } from 'react';
import { Folder, FolderOpen, FolderPlus, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import type {
  BookmarkFolder,
  BookmarkImportPreview,
  BookmarkItem,
  TabSnapshot,
} from '@verb/shared-types';

interface BookmarksPanelProps {
  bookmarks: BookmarkItem[];
  folders: BookmarkFolder[];
  activeTab: TabSnapshot | null;
  onCloseModal: () => void;
}

export function BookmarksPanel({
  bookmarks,
  folders,
  activeTab,
  onCloseModal,
}: BookmarksPanelProps) {
  const [search, setSearch] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [newFolderTitle, setNewFolderTitle] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [importPreview, setImportPreview] = useState<{
    html: string;
    preview: BookmarkImportPreview;
  } | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [confirmBulkOpen, setConfirmBulkOpen] = useState<BookmarkItem[] | null>(null);

  const visibleBookmarks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookmarks.filter((b) => {
      if (selectedFolderId !== null && b.folderId !== selectedFolderId) return false;
      if (!q) return true;
      return b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q);
    });
  }, [bookmarks, selectedFolderId, search]);

  const handleAddBookmark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newUrl.trim()) return;
    const url = newUrl.includes('://') ? newUrl.trim() : `https://${newUrl.trim()}`;
    const res = await window.verbBrowser.createBookmark({
      title: newTitle.trim(),
      url,
      folderId: selectedFolderId,
    });
    setImportNotice(res.isDuplicate ? 'Added (duplicate URL detected in profile).' : null);
    setNewTitle('');
    setNewUrl('');
  };

  const handleFileImport = async (file: File) => {
    const html = await file.text();
    const preview = await window.verbBrowser.previewBookmarkImport(html);
    setImportPreview({ html, preview });
  };

  const confirmImport = async (skipDuplicates: boolean) => {
    if (!importPreview) return;
    const res = await window.verbBrowser.importBookmarksHtml(importPreview.html, skipDuplicates);
    setImportPreview(null);
    setImportNotice(
      `Imported ${res.importedCount} bookmarks (${res.skippedDuplicates} duplicates skipped, ${res.rejectedUnsafeCount} unsafe URLs blocked).`
    );
  };

  const openFolderInTabs = (items: BookmarkItem[]) => {
    if (items.length > 5 && !confirmBulkOpen) {
      setConfirmBulkOpen(items);
      return;
    }
    for (const item of items) {
      void window.verbBrowser.createTab({ url: item.url, activate: false });
    }
    setConfirmBulkOpen(null);
    onCloseModal();
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Bookmarks</h3>
          <p className="text-[var(--verb-text-muted)]">
            Profile-scoped bookmarks &amp; nested folders. Imported HTML is sanitized as untrusted data.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeTab && activeTab.url.startsWith('http') && (
            <button
              type="button"
              onClick={() =>
                void window.verbBrowser.createBookmark({
                  title: activeTab.title || activeTab.url,
                  url: activeTab.url,
                  folderId: selectedFolderId,
                  faviconUrl: activeTab.faviconUrl,
                })
              }
              className="h-8 px-2.5 rounded bg-[#A3E635] text-[#111111] font-semibold inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Bookmark Active Tab
            </button>
          )}
          <label
            className="h-8 px-2.5 rounded border inline-flex items-center gap-1.5 cursor-pointer"
            style={{ borderColor: 'var(--verb-border)' }}
          >
            <Upload className="w-3.5 h-3.5" /> Import HTML
            <input
              type="file"
              accept=".html,.htm"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileImport(file);
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            onClick={() => void window.verbBrowser.exportBookmarksHtml()}
            className="h-8 px-2.5 rounded border"
            style={{ borderColor: 'var(--verb-border)' }}
          >
            Export HTML
          </button>
          <button
            type="button"
            onClick={() => void window.verbBrowser.exportBookmarksJson()}
            className="h-8 px-2.5 rounded border"
            style={{ borderColor: 'var(--verb-border)' }}
          >
            Export JSON
          </button>
        </div>
      </div>

      {importNotice && (
        <div className="p-2.5 rounded border border-[#A3E635]/40 bg-[#A3E635]/10 text-[11px]">
          {importNotice}
        </div>
      )}

      {importPreview && (
        <div
          className="p-3 rounded-lg border space-y-2"
          style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
        >
          <div className="font-semibold">Bookmark Import Preview</div>
          <div className="text-[11px] text-[var(--verb-text-muted)]">
            Found {importPreview.preview.totalFound} links · Valid: {importPreview.preview.validCount}{' '}
            · Duplicates: {importPreview.preview.duplicateCount} · Rejected Unsafe URLs:{' '}
            {importPreview.preview.rejectedUnsafeCount}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void confirmImport(true)}
              className="h-7 px-3 rounded bg-[#A3E635] text-[#111111] font-semibold"
            >
              Import (Skip Duplicates)
            </button>
            <button
              type="button"
              onClick={() => void confirmImport(false)}
              className="h-7 px-3 rounded border"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              Import All Valid
            </button>
            <button
              type="button"
              onClick={() => setImportPreview(null)}
              className="h-7 px-2.5 rounded border"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {confirmBulkOpen && (
        <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 flex items-center justify-between">
          <span>Open all {confirmBulkOpen.length} bookmarks in new tabs?</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => openFolderInTabs(confirmBulkOpen)}
              className="h-7 px-3 rounded bg-[#A3E635] text-[#111111] font-semibold"
            >
              Confirm Open
            </button>
            <button
              type="button"
              onClick={() => setConfirmBulkOpen(null)}
              className="h-7 px-2.5 rounded border"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-4">
        <div className="space-y-2 border-r pr-3" style={{ borderColor: 'var(--verb-border)' }}>
          <button
            type="button"
            onClick={() => setSelectedFolderId(null)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (draggedId) {
                void window.verbBrowser.updateBookmark({ id: draggedId, folderId: null });
                setDraggedId(null);
              }
            }}
            className={`w-full flex items-center gap-2 px-2 py-1.5 rounded text-left ${
              selectedFolderId === null ? 'bg-[var(--verb-surface-elevated)] font-semibold' : ''
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#A3E635]" />
            All Bookmarks ({bookmarks.length})
          </button>

          {folders.map((folder) => (
            <div
              key={folder.id}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (draggedId) {
                  void window.verbBrowser.updateBookmark({ id: draggedId, folderId: folder.id });
                  setDraggedId(null);
                }
              }}
              className={`flex items-center justify-between px-2 py-1.5 rounded ${
                selectedFolderId === folder.id ? 'bg-[var(--verb-surface-elevated)] font-semibold' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => setSelectedFolderId(folder.id)}
                className="flex items-center gap-1.5 truncate flex-1 text-left"
              >
                <Folder className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{folder.title}</span>
              </button>
              <button
                type="button"
                onClick={() => void window.verbBrowser.deleteBookmarkFolder(folder.id)}
                className="p-0.5 text-[var(--verb-text-muted)] hover:text-red-400"
                title="Delete folder"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newFolderTitle.trim()) return;
              void window.verbBrowser.createBookmarkFolder(newFolderTitle.trim(), selectedFolderId);
              setNewFolderTitle('');
            }}
            className="flex gap-1 pt-2"
          >
            <input
              type="text"
              value={newFolderTitle}
              onChange={(e) => setNewFolderTitle(e.target.value)}
              placeholder="New folder..."
              className="flex-1 min-w-0 h-7 px-2 rounded border bg-transparent outline-none"
              style={{ borderColor: 'var(--verb-border)' }}
            />
            <button
              type="submit"
              className="h-7 px-2 rounded border"
              style={{ borderColor: 'var(--verb-border)' }}
              title="Create folder"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>

        <div className="space-y-3">
          <div className="flex gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search bookmarks..."
              className="flex-1 h-8 px-2.5 rounded border bg-[var(--verb-bg)] outline-none"
              style={{ borderColor: 'var(--verb-border)' }}
            />
            {visibleBookmarks.length > 0 && (
              <button
                type="button"
                onClick={() => openFolderInTabs(visibleBookmarks)}
                className="h-8 px-2.5 rounded border"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                Open All ({visibleBookmarks.length})
              </button>
            )}
          </div>

          <form onSubmit={(e) => void handleAddBookmark(e)} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Title"
              className="flex-1 min-w-[120px] h-8 px-2 rounded border bg-[var(--verb-bg)] outline-none"
              style={{ borderColor: 'var(--verb-border)' }}
            />
            <input
              type="text"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="https://example.com"
              className="flex-1 min-w-[180px] h-8 px-2 rounded border bg-[var(--verb-bg)] outline-none"
              style={{ borderColor: 'var(--verb-border)' }}
            />
            <button
              type="submit"
              className="h-8 px-3 rounded border"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              Add
            </button>
          </form>

          <div className="border rounded-lg divide-y" style={{ borderColor: 'var(--verb-border)' }}>
            {visibleBookmarks.length === 0 ? (
              <div className="p-6 text-center text-[var(--verb-text-muted)]">No bookmarks found.</div>
            ) : (
              visibleBookmarks.map((bm) => (
                <div
                  key={bm.id}
                  draggable
                  onDragStart={() => setDraggedId(bm.id)}
                  className="flex items-center gap-2 px-3 py-2 hover:bg-[var(--verb-surface-elevated)]"
                  style={{ borderColor: 'var(--verb-border)' }}
                >
                  {editingId === bm.id ? (
                    <div className="flex-1 flex gap-2">
                      <input
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="flex-1 h-7 px-2 rounded border bg-[var(--verb-bg)]"
                        style={{ borderColor: 'var(--verb-border)' }}
                      />
                      <input
                        value={editUrl}
                        onChange={(e) => setEditUrl(e.target.value)}
                        className="flex-1 h-7 px-2 rounded border bg-[var(--verb-bg)]"
                        style={{ borderColor: 'var(--verb-border)' }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          void window.verbBrowser.updateBookmark({
                            id: bm.id,
                            title: editTitle,
                            url: editUrl,
                          });
                          setEditingId(null);
                        }}
                        className="h-7 px-2.5 rounded bg-[#A3E635] text-[#111111] font-semibold"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          void window.verbBrowser.createTab({ url: bm.url, activate: true });
                          onCloseModal();
                        }}
                        className="flex-1 min-w-0 text-left flex items-center gap-2"
                      >
                        <span className="font-medium truncate">{bm.title}</span>
                        <span className="text-[var(--verb-text-muted)] truncate text-[11px]">
                          {bm.url}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(bm.id);
                          setEditTitle(bm.title);
                          setEditUrl(bm.url);
                        }}
                        className="p-1 text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
                        title="Edit bookmark"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void window.verbBrowser.deleteBookmark(bm.id)}
                        className="p-1 text-[var(--verb-text-muted)] hover:text-red-400"
                        title="Remove bookmark"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

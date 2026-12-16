import { useState } from 'react';
import {
  Columns2,
  Copy,
  FolderPlus,
  Globe,
  Layers,
  Loader2,
  Moon,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Shield,
  Volume2,
  X,
} from 'lucide-react';
import type {
  ActivePanelId,
  ProfileRecord,
  TabGroup,
  TabLayoutMode,
  TabSnapshot,
  WorkspaceRecord,
} from '@verb/shared-types';

interface TabStripProps {
  tabs: TabSnapshot[];
  groups: TabGroup[];
  activeTabId: string | null;
  layout: TabLayoutMode;
  isPrivateWindow: boolean;
  canReopenClosed: boolean;
  isMac: boolean;
  activeProfile: ProfileRecord;
  activeWorkspace: WorkspaceRecord;
  workspaces: WorkspaceRecord[];
  onOpenPanel: (panel: ActivePanelId) => void;
}

const GROUP_DOT_CLASSES: Record<TabGroup['color'], string> = {
  lime: 'bg-[#A3E635]',
  blue: 'bg-sky-400',
  amber: 'bg-amber-400',
  rose: 'bg-rose-400',
  neutral: 'bg-neutral-400',
};

export function TabStrip({
  tabs,
  groups,
  activeTabId,
  layout,
  isPrivateWindow,
  canReopenClosed,
  isMac,
  activeProfile,
  activeWorkspace,
  workspaces,
  onOpenPanel,
}: TabStripProps) {
  const [draggedTabId, setDraggedTabId] = useState<string | null>(null);
  const [menuTabId, setMenuTabId] = useState<string | null>(null);

  const groupMap = new Map(groups.map((g) => [g.id, g]));

  const handleDropOnTab = (targetIndex: number) => {
    if (!draggedTabId) return;
    void window.verbBrowser.reorderTab(draggedTabId, targetIndex);
    setDraggedTabId(null);
  };

  if (layout === 'vertical') {
    return (
      <aside
        className="w-[232px] shrink-0 h-full flex flex-col border-r select-none"
        style={{
          backgroundColor: 'var(--verb-bg)',
          borderColor: 'var(--verb-border)',
        }}
        aria-label="Vertical tabs"
      >
        <div
          className={`h-[38px] flex items-center justify-between px-3 border-b app-drag ${
            isMac ? 'pl-[84px]' : ''
          }`}
          style={{ borderColor: 'var(--verb-border)' }}
        >
          <span className="font-bold tracking-tight text-sm flex items-center gap-1.5">
            <span>
              verb<span className="text-[#A3E635]">.</span>
            </span>
            {isPrivateWindow && (
              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 font-mono">
                <Shield className="w-2.5 h-2.5" /> PRIV
              </span>
            )}
          </span>
          <div className="flex items-center gap-1 no-drag">
            {canReopenClosed && (
              <button
                type="button"
                onClick={() => void window.verbBrowser.reopenClosedTab()}
                className="p-1 rounded hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
                title="Reopen closed tab"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => void window.verbBrowser.createTab()}
              className="p-1 rounded hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text)]"
              title="New tab (Cmd/Ctrl+T)"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {!isPrivateWindow && (
          <div
            className="px-2 py-1.5 border-b flex items-center gap-1.5 text-[11px]"
            style={{ borderColor: 'var(--verb-border)' }}
          >
            <button
              type="button"
              onClick={() => onOpenPanel('spaces')}
              className="flex-1 flex items-center gap-1.5 px-2 py-1 rounded hover:bg-[var(--verb-surface-elevated)] truncate text-left"
              title="Switch Workspace"
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: activeWorkspace.color }}
              />
              <span className="truncate font-medium">{activeWorkspace.name}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenPanel('profiles')}
              className="px-2 py-1 rounded border text-[10px] font-mono truncate max-w-[82px]"
              style={{ borderColor: 'var(--verb-border)' }}
              title="Switch Profile"
            >
              {activeProfile.name}
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-2 space-y-1 tab-scroll" role="tablist">
          {groups.map((grp) => (
            <button
              key={grp.id}
              type="button"
              onClick={() => void window.verbBrowser.toggleGroupCollapse(grp.id)}
              className="w-full flex items-center gap-2 px-2 py-1 text-[11px] font-medium uppercase tracking-wider text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
            >
              <span className={`w-2 h-2 rounded-full ${GROUP_DOT_CLASSES[grp.color]}`} />
              <span className="truncate flex-1 text-left">{grp.title}</span>
              <span className="font-mono text-[10px]">{grp.collapsed ? '+' : '−'}</span>
            </button>
          ))}

          {tabs.map((tab, index) => {
            const grp = tab.groupId ? groupMap.get(tab.groupId) : null;
            if (grp?.collapsed && tab.id !== activeTabId) return null;
            const active = tab.id === activeTabId;

            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={active}
                draggable
                onDragStart={() => setDraggedTabId(tab.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDropOnTab(index)}
                onClick={() => void window.verbBrowser.switchTab(tab.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenuTabId(menuTabId === tab.id ? null : tab.id);
                }}
                className={`group relative flex items-center gap-2 px-2.5 py-1.5 rounded-md cursor-pointer border text-xs transition-colors ${
                  active
                    ? 'bg-[var(--verb-surface-elevated)] border-[#A3E635] text-[var(--verb-text)]'
                    : 'bg-transparent border-transparent hover:bg-[var(--verb-surface)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]'
                } ${tab.isSuspended ? 'opacity-65' : ''}`}
              >
                <TabIcon tab={tab} />
                <span className="truncate flex-1">{tab.title || 'New Tab'}</span>
                {tab.isPinned && <Pin className="w-3 h-3 shrink-0 text-[#A3E635]" />}
                {tab.isAudioPlaying && <Volume2 className="w-3 h-3 shrink-0 text-[#A3E635]" />}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void window.verbBrowser.closeTab(tab.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-[var(--verb-border)]"
                  title="Close tab"
                >
                  <X className="w-3 h-3" />
                </button>
                {menuTabId === tab.id && (
                  <TabContextMenu
                    tab={tab}
                    groups={groups}
                    workspaces={workspaces}
                    activeWorkspaceId={activeWorkspace.id}
                    isPrivateWindow={isPrivateWindow}
                    onCloseMenu={() => setMenuTabId(null)}
                  />
                )}
              </div>
            );
          })}
        </div>
      </aside>
    );
  }

  return (
    <div
      className={`h-[38px] flex items-center gap-1.5 px-2 border-b app-drag select-none ${
        isMac ? 'pl-[84px]' : ''
      }`}
      style={{
        backgroundColor: 'var(--verb-bg)',
        borderColor: 'var(--verb-border)',
      }}
    >
      <div className="flex items-center gap-1.5 pr-1 no-drag">
        <span className="font-bold tracking-tight text-sm">
          verb<span className="text-[#A3E635]">.</span>
        </span>
        {isPrivateWindow ? (
          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 font-mono">
            <Shield className="w-2.5 h-2.5" /> PRIVATE
          </span>
        ) : (
          <button
            type="button"
            onClick={() => onOpenPanel('spaces')}
            className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border hover:bg-[var(--verb-surface-elevated)] font-mono"
            style={{ borderColor: 'var(--verb-border)' }}
            title={`Workspace: ${activeWorkspace.name} (click to switch)`}
          >
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: activeWorkspace.color }}
            />
            {activeWorkspace.name}
          </button>
        )}
      </div>

      <div
        className="flex items-center gap-1 flex-1 overflow-x-auto tab-scroll no-drag"
        role="tablist"
        aria-label="Browser tabs"
      >
        {tabs.map((tab, index) => {
          const grp = tab.groupId ? groupMap.get(tab.groupId) : null;
          if (grp?.collapsed && tab.id !== activeTabId) return null;
          const active = tab.id === activeTabId;

          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={active}
              draggable
              onDragStart={() => setDraggedTabId(tab.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => handleDropOnTab(index)}
              onClick={() => void window.verbBrowser.switchTab(tab.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenuTabId(menuTabId === tab.id ? null : tab.id);
              }}
              className={`group relative flex items-center gap-1.5 h-[28px] px-2.5 rounded-md cursor-pointer border text-xs transition-colors shrink-0 ${
                tab.isPinned ? 'w-[38px] justify-center px-1' : 'min-w-[120px] max-w-[205px]'
              } ${
                active
                  ? 'bg-[var(--verb-surface-elevated)] border-[#A3E635] text-[var(--verb-text)]'
                  : 'bg-[var(--verb-surface)] border-[var(--verb-border)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]'
              } ${tab.isSuspended ? 'opacity-65' : ''}`}
              title={tab.title || tab.url}
            >
              {grp && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${GROUP_DOT_CLASSES[grp.color]}`} />}
              <TabIcon tab={tab} />
              {!tab.isPinned && (
                <>
                  <span className="truncate flex-1">{tab.title || 'New Tab'}</span>
                  {tab.isAudioPlaying && <Volume2 className="w-3 h-3 shrink-0 text-[#A3E635]" />}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void window.verbBrowser.closeTab(tab.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-[var(--verb-border)]"
                    aria-label={`Close ${tab.title}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </>
              )}
              {menuTabId === tab.id && (
                <TabContextMenu
                  tab={tab}
                  groups={groups}
                  workspaces={workspaces}
                  activeWorkspaceId={activeWorkspace.id}
                  isPrivateWindow={isPrivateWindow}
                  onCloseMenu={() => setMenuTabId(null)}
                />
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-1 no-drag">
        {canReopenClosed && (
          <button
            type="button"
            onClick={() => void window.verbBrowser.reopenClosedTab()}
            className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
            title="Reopen recently closed tab (Cmd/Ctrl+Shift+T)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={() => void window.verbBrowser.createTab()}
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text)]"
          title="New Tab (Cmd/Ctrl+T)"
          aria-label="New Tab"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

function TabIcon({ tab }: { tab: TabSnapshot }) {
  if (tab.isLoading) {
    return <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-[#A3E635]" />;
  }
  if (tab.isSuspended) {
    return <Moon className="w-3.5 h-3.5 shrink-0 opacity-70" />;
  }
  if (tab.faviconUrl) {
    return (
      <img
        src={tab.faviconUrl}
        alt=""
        className="w-3.5 h-3.5 shrink-0 rounded-xs object-contain"
      />
    );
  }
  return <Globe className="w-3.5 h-3.5 shrink-0 opacity-60" />;
}

function TabContextMenu({
  tab,
  groups,
  workspaces,
  activeWorkspaceId,
  isPrivateWindow,
  onCloseMenu,
}: {
  tab: TabSnapshot;
  groups: TabGroup[];
  workspaces: WorkspaceRecord[];
  activeWorkspaceId: string;
  isPrivateWindow: boolean;
  onCloseMenu: () => void;
}) {
  return (
    <div
      className="fixed z-50 mt-36 w-52 rounded-lg border shadow-xl p-1 text-xs"
      style={{
        backgroundColor: 'var(--verb-surface)',
        borderColor: 'var(--verb-border)',
        color: 'var(--verb-text)',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => {
          void window.verbBrowser.togglePinTab(tab.id);
          onCloseMenu();
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--verb-surface-elevated)] text-left"
      >
        {tab.isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
        {tab.isPinned ? 'Unpin tab' : 'Pin tab'}
      </button>
      <button
        type="button"
        onClick={() => {
          void window.verbBrowser.duplicateTab(tab.id);
          onCloseMenu();
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--verb-surface-elevated)] text-left"
      >
        <Copy className="w-3.5 h-3.5" />
        Duplicate tab
      </button>
      <button
        type="button"
        onClick={() => {
          void window.verbBrowser.openSplitView({ rightTabId: tab.id });
          onCloseMenu();
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--verb-surface-elevated)] text-left"
      >
        <Columns2 className="w-3.5 h-3.5" />
        Open in split right
      </button>
      <button
        type="button"
        onClick={() => {
          const title = `Group ${groups.length + 1}`;
          void window.verbBrowser.createGroup(title, 'lime', tab.id);
          onCloseMenu();
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--verb-surface-elevated)] text-left"
      >
        <FolderPlus className="w-3.5 h-3.5" />
        New group with tab
      </button>
      {tab.groupId && (
        <button
          type="button"
          onClick={() => {
            void window.verbBrowser.assignGroup(tab.id, null);
            onCloseMenu();
          }}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--verb-surface-elevated)] text-left"
        >
          Remove from group
        </button>
      )}
      {!isPrivateWindow &&
        workspaces
          .filter((w) => w.id !== activeWorkspaceId)
          .slice(0, 4)
          .map((ws) => (
            <button
              key={ws.id}
              type="button"
              onClick={() => {
                void window.verbBrowser.moveTabToWorkspace(tab.id, ws.id);
                onCloseMenu();
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--verb-surface-elevated)] text-left"
            >
              <Layers className="w-3.5 h-3.5" />
              Move to {ws.name}
            </button>
          ))}
    </div>
  );
}

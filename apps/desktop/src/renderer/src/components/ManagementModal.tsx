import {
  Activity,
  Bookmark,
  Download,
  History,
  Layers,
  Lock,
  Mic,
  Settings,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import type { ActivePanelId, BrowserWindowState } from '@verb/shared-types';
import { HistoryPanel } from './panels/HistoryPanel.js';
import { BookmarksPanel } from './panels/BookmarksPanel.js';
import { DownloadsPanel } from './panels/DownloadsPanel.js';
import { ProfilesPanel, SpacesPanel } from './panels/ProfilesSpacesPanel.js';
import { GeneralSettingsPanel, PrivacyPanel } from './panels/PrivacySettingsPanel.js';
import { PulsePanel } from './panels/PulsePanel.js';
import { VerbGuardPanel } from './panels/VerbGuardPanel.js';
import { VoicePanel } from './VoicePanel.js';

interface ManagementModalProps {
  activePanel: Exclude<ActivePanelId, null>;
  state: BrowserWindowState;
  onSelectPanel: (panel: ActivePanelId) => void;
  onClose: () => void;
}

const NAV_ITEMS: Array<{
  id: Exclude<ActivePanelId, null>;
  label: string;
  icon: typeof History;
}> = [
  { id: 'history', label: 'History', icon: History },
  { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark },
  { id: 'downloads', label: 'Downloads', icon: Download },
  { id: 'profiles', label: 'Profiles', icon: User },
  { id: 'spaces', label: 'Spaces', icon: Layers },
  { id: 'guard', label: 'Verb Guard', icon: ShieldCheck },
  { id: 'pulse', label: 'Verb Pulse', icon: Activity },
  { id: 'voice', label: 'Verb Voice', icon: Mic },
  { id: 'privacy', label: 'Privacy Center', icon: Lock },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function ManagementModal({
  activePanel,
  state,
  onSelectPanel,
  onClose,
}: ManagementModalProps) {
  const activeTab = state.tabs.find((t) => t.id === state.activeTabId) ?? null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl h-[82vh] rounded-xl border shadow-2xl overflow-hidden flex"
        style={{
          backgroundColor: 'var(--verb-surface)',
          borderColor: 'var(--verb-border)',
          color: 'var(--verb-text)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <nav
          className="w-48 shrink-0 border-r p-3 flex flex-col gap-1"
          style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
          aria-label="Verb manager navigation"
        >
          <div className="px-2 pb-3 text-sm font-bold">
            verb<span className="text-[#A3E635]">.</span>
          </div>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const selected = activePanel === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectPanel(item.id)}
                className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-left transition-colors ${
                  selected
                    ? 'bg-[#A3E635] text-[#111111] font-semibold'
                    : 'text-[var(--verb-text-muted)] hover:bg-[var(--verb-surface)] hover:text-[var(--verb-text)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex-1 flex flex-col min-w-0">
          <div
            className="h-11 shrink-0 flex items-center justify-between px-5 border-b"
            style={{ borderColor: 'var(--verb-border)' }}
          >
            <span className="text-xs font-mono text-[var(--verb-text-muted)]">
              Profile: {state.activeProfile.name} · Space: {state.activeWorkspace.name}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded hover:bg-[var(--verb-surface-elevated)]"
              aria-label="Close panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5">
            {activePanel === 'history' && (
              <HistoryPanel
                retentionDays={state.settings.privacy.historyRetentionDays}
                onCloseModal={onClose}
              />
            )}
            {activePanel === 'bookmarks' && (
              <BookmarksPanel
                bookmarks={state.bookmarks}
                folders={state.bookmarkFolders}
                activeTab={activeTab}
                onCloseModal={onClose}
              />
            )}
            {activePanel === 'downloads' && (
              <DownloadsPanel downloads={state.downloads} privacy={state.settings.privacy} />
            )}
            {activePanel === 'profiles' && (
              <ProfilesPanel
                profiles={state.profiles}
                activeProfileId={state.activeProfile.id}
                isPrivateWindow={state.isPrivateWindow}
              />
            )}
            {activePanel === 'spaces' && (
              <SpacesPanel
                workspaces={state.workspaces}
                activeWorkspaceId={state.activeWorkspace.id}
                profileName={state.activeProfile.name}
                isPrivateWindow={state.isPrivateWindow}
              />
            )}
            {activePanel === 'guard' && <VerbGuardPanel state={state} />}
            {activePanel === 'pulse' && <PulsePanel state={state} />}
            {activePanel === 'voice' && <VoicePanel isPrivateWindow={state.isPrivateWindow} />}
            {activePanel === 'privacy' && <PrivacyPanel state={state} />}
            {activePanel === 'settings' && <GeneralSettingsPanel state={state} />}
          </div>
        </div>
      </div>
    </div>
  );
}

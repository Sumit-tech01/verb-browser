import { useEffect, useState } from 'react';
import {
  AlertOctagon,
  Download,
  FileCheck,
  Globe,
  Lock,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  AgentCapabilityId,
  BrowserWindowState,
  ManifestVerifyResult,
  SecurityAuditEvent,
  SecurityEventCategory,
  SecurityGuardSnapshot,
  SecuritySeverity,
  SiteAiAccessLevel,
} from '@verb/shared-types';

interface VerbGuardPanelProps {
  state: BrowserWindowState;
}

export function VerbGuardPanel({ state }: VerbGuardPanelProps) {
  const [subTab, setSubTab] = useState<'overview' | 'trust' | 'audit' | 'updates'>('overview');
  const [snapshot, setSnapshot] = useState<SecurityGuardSnapshot | null>(null);
  const [auditEvents, setAuditEvents] = useState<SecurityAuditEvent[]>([]);
  const [originInput, setOriginInput] = useState('');
  const [accessLevel, setAccessLevel] = useState<SiteAiAccessLevel>('read_only');
  const [grantAccount, setGrantAccount] = useState(false);
  const [allowFormPrep, setAllowFormPrep] = useState(false);
  const [ruleNote, setRuleNote] = useState('');
  const [auditQuery, setAuditQuery] = useState('');
  const [auditSeverity, setAuditSeverity] = useState<'' | SecuritySeverity>('');
  const [auditCategory, setAuditCategory] = useState<'' | SecurityEventCategory>('');
  const [manifestJson, setManifestJson] = useState('');
  const [publicKeyPem, setPublicKeyPem] = useState('');
  const [manifestResult, setManifestResult] = useState<ManifestVerifyResult | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const activeTab = state.tabs.find((t) => t.id === state.activeTabId) ?? null;

  const refresh = async () => {
    const snap = await window.verbBrowser.getSecurityGuardSnapshot();
    setSnapshot(snap);
    setAuditEvents(snap.auditEvents);
  };

  useEffect(() => {
    void refresh();
    const unsub = window.verbBrowser.onGuardSnapshot((next) => {
      setSnapshot(next);
      setAuditEvents(next.auditEvents);
    });
    return () => unsub();
  }, [state.activeProfile.id]);

  const handleToggleSafeMode = async () => {
    if (!snapshot) return;
    const next = !snapshot.guardState.safeMode;
    await window.verbBrowser.toggleSafeMode(next);
    setStatusMessage(
      next
        ? 'Safe Mode active: browsing continues normally with AI and Autopilot disabled.'
        : 'Safe Mode disabled.'
    );
    await refresh();
  };

  const handleLockdownToggle = async () => {
    if (!snapshot) return;
    if (snapshot.guardState.lockdownActive) {
      await window.verbBrowser.clearEmergencyLockdown();
      setStatusMessage('Emergency agent lockdown cleared.');
    } else {
      await window.verbBrowser.triggerEmergencyLockdown('Manual Emergency Lockdown triggered from Verb Guard');
      setStatusMessage('Emergency Lockdown active: all agent tasks and pending approvals cancelled.');
    }
    await refresh();
  };

  const handleToggleCapability = async (capId: AgentCapabilityId, revoked: boolean) => {
    await window.verbBrowser.setCapabilityRevoked(capId, !revoked);
    await refresh();
  };

  const handleSaveSiteRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!originInput.trim()) return;
    try {
      await window.verbBrowser.setSiteAiPolicy({
        origin: originInput.trim(),
        accessLevel,
        grantAccountAccess: grantAccount,
        allowFormPrep,
        note: ruleNote.trim(),
      });
      setOriginInput('');
      setRuleNote('');
      setStatusMessage('Saved Verb Trust site permission rule.');
      await refresh();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handleFilterAudit = async () => {
    const filtered = await window.verbBrowser.querySecurityAuditEvents({
      query: auditQuery.trim() || undefined,
      severity: auditSeverity || undefined,
      category: auditCategory || undefined,
      limit: 200,
    });
    setAuditEvents(filtered);
  };

  const handleExportAudit = async (format: 'json' | 'markdown') => {
    const res = await window.verbBrowser.exportSecurityAuditLog(format);
    if (res.saved && res.path) {
      setStatusMessage(`Exported redacted Verb Audit log to ${res.path}`);
    }
  };

  const handleVerifyManifest = async () => {
    try {
      const res = await window.verbBrowser.verifyReleaseManifest({
        manifestJson,
        publicKeyPem,
        currentVersionCode: 600,
        expectedPlatform: 'darwin-x64',
      });
      setManifestResult(res);
    } catch (err) {
      setManifestResult({
        valid: false,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  };

  if (!snapshot) {
    return <div className="text-xs text-[var(--verb-text-muted)]">Loading Verb Guard...</div>;
  }

  const g = snapshot.guardState;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#A3E635]" />
            Verb Guard — Independent Policy, Trust & Audit
          </h2>
          <p className="text-xs text-[var(--verb-text-muted)] mt-0.5">
            Enforced outside the language model. Webpages remain untrusted; passwords, OTPs, and real external submits stay protected.
          </p>
        </div>
        <span
          className={`px-2 py-1 rounded text-[11px] font-mono border shrink-0 ${
            g.lockdownActive
              ? 'border-red-500/40 text-red-400 bg-red-500/10'
              : g.safeMode
                ? 'border-amber-500/40 text-amber-400 bg-amber-500/10'
                : g.sentinelStatus === 'elevated'
                  ? 'border-amber-500/40 text-amber-300 bg-amber-500/10'
                  : 'border-[#A3E635]/40 text-[#A3E635] bg-[#A3E635]/10'
          }`}
        >
          {g.lockdownActive
            ? 'LOCKED DOWN'
            : g.safeMode
              ? 'SAFE MODE'
              : `SENTINEL: ${g.sentinelStatus.toUpperCase()}`}
        </span>
      </div>

      {statusMessage && (
        <div
          className="px-3 py-2 rounded-lg border text-xs flex items-center justify-between"
          style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
        >
          <span>{statusMessage}</span>
          <button type="button" onClick={() => setStatusMessage(null)} className="underline text-[11px]">
            Dismiss
          </button>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex items-center gap-1 border-b pb-2" style={{ borderColor: 'var(--verb-border)' }}>
        {(
          [
            { id: 'overview', label: 'Guard & Safe Mode' },
            { id: 'trust', label: 'Verb Trust (Sites)' },
            { id: 'audit', label: `Verb Audit (${auditEvents.length})` },
            { id: 'updates', label: 'Dependencies & Updates' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              subTab === tab.id
                ? 'bg-[#A3E635] text-[#111111] font-semibold'
                : 'text-[var(--verb-text-muted)] hover:bg-[var(--verb-surface-elevated)] hover:text-[var(--verb-text)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {subTab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div
              className="p-3.5 rounded-lg border space-y-2"
              style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold flex items-center gap-1.5">
                  <AlertOctagon className="w-4 h-4 text-red-400" />
                  Emergency Agent Lockdown
                </span>
                <span className="text-[10px] font-mono text-[var(--verb-text-muted)]">Cmd/Ctrl+Shift+X</span>
              </div>
              <p className="text-[11px] text-[var(--verb-text-muted)]">
                Immediately cancels all running Autopilot tasks, aborts local model calls, invalidates pending approvals, and locks down agent execution.
              </p>
              <button
                type="button"
                onClick={() => void handleLockdownToggle()}
                className={`w-full py-2 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  g.lockdownActive
                    ? 'bg-[#A3E635] text-[#111111]'
                    : 'bg-red-600 hover:bg-red-500 text-white'
                }`}
              >
                {g.lockdownActive ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                {g.lockdownActive ? 'Clear Agent Lockdown' : 'Trigger Emergency Agent Lockdown'}
              </button>
            </div>

            <div
              className="p-3.5 rounded-lg border space-y-2"
              style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-amber-400" />
                  Browser Safe Mode
                </span>
                <span className="text-[10px] font-mono text-[var(--verb-text-muted)]">
                  {g.safeMode ? 'ACTIVE' : 'OFF'}
                </span>
              </div>
              <p className="text-[11px] text-[var(--verb-text-muted)]">
                Disables Autopilot, local AI inference, and webpage context extraction while keeping traditional tabs, bookmarks, and navigation 100% functional.
              </p>
              <button
                type="button"
                onClick={() => void handleToggleSafeMode()}
                aria-label="Toggle Browser Safe Mode"
                className={`w-full py-2 px-3 rounded-md text-xs font-semibold border ${
                  g.safeMode
                    ? 'bg-amber-500 text-[#111111] border-amber-400'
                    : 'border-[var(--verb-border)] hover:bg-[var(--verb-surface-elevated)]'
                }`}
              >
                {g.safeMode ? 'Disable Safe Mode' : 'Enable Safe Mode'}
              </button>
            </div>
          </div>

          <div
            className="p-3.5 rounded-lg border space-y-2"
            style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold">Granular Agent Capabilities (Task-Scoped & Revocable)</h3>
              <span className="text-[11px] text-[var(--verb-text-muted)]">
                External submits disabled globally
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {snapshot.capabilityDescriptors.map((cap) => (
                <div
                  key={cap.id}
                  className="p-2 rounded border flex items-center justify-between gap-2 text-xs"
                  style={{ borderColor: 'var(--verb-border)' }}
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] truncate">{cap.id}</div>
                    <div className="text-[10px] text-[var(--verb-text-muted)] truncate">{cap.label}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleCapability(cap.id, cap.revoked)}
                    className={`px-2 py-1 rounded text-[11px] font-semibold shrink-0 ${
                      cap.revoked
                        ? 'bg-red-500/20 text-red-400 border border-red-500/40'
                        : 'border border-[var(--verb-border)] hover:bg-[var(--verb-surface-elevated)]'
                    }`}
                  >
                    {cap.revoked ? 'Revoked (Restore)' : 'Revoke'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'trust' && (
        <div className="space-y-4">
          <form
            onSubmit={handleSaveSiteRule}
            className="p-3.5 rounded-lg border space-y-3"
            style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[#A3E635]" />
                Configure Website AI & Autopilot Boundary
              </h3>
              {activeTab?.url.startsWith('http') && (
                <button
                  type="button"
                  onClick={() => {
                    try {
                      setOriginInput(new URL(activeTab.url).origin);
                    } catch {
                      // ignore
                    }
                  }}
                  className="text-[11px] text-[#A3E635] underline"
                >
                  Use Current Tab Origin
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <input
                type="text"
                value={originInput}
                onChange={(e) => setOriginInput(e.target.value)}
                placeholder="https://example.com"
                className="px-2.5 py-1.5 rounded border bg-transparent text-xs"
                style={{ borderColor: 'var(--verb-border)' }}
              />
              <select
                value={accessLevel}
                onChange={(e) => setAccessLevel(e.target.value as SiteAiAccessLevel)}
                aria-label="Site AI access level"
                className="px-2.5 py-1.5 rounded border bg-[var(--verb-surface)] text-xs"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                <option value="read_only">Read-Only AI (No clicks or forms)</option>
                <option value="ai_disabled">AI Disabled Completely</option>
                <option value="scoped_agent">Scoped Agent Allowed (Still gated)</option>
              </select>
              <input
                type="text"
                value={ruleNote}
                onChange={(e) => setRuleNote(e.target.value)}
                placeholder="Optional note (e.g. banking)"
                className="px-2.5 py-1.5 rounded border bg-transparent text-xs"
                style={{ borderColor: 'var(--verb-border)' }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-4">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={grantAccount}
                    onChange={(e) => setGrantAccount(e.target.checked)}
                  />
                  Allow reading authorized logged-in views
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={allowFormPrep}
                    onChange={(e) => setAllowFormPrep(e.target.checked)}
                  />
                  Allow non-sensitive form prep
                </label>
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 rounded bg-[#A3E635] text-[#111111] font-semibold text-xs"
              >
                Save Site Trust Rule
              </button>
            </div>
          </form>

          <div className="space-y-2">
            {snapshot.sitePolicies.length === 0 ? (
              <div
                className="p-4 rounded-lg border text-xs text-[var(--verb-text-muted)]"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                No custom per-website AI rules configured for profile "{state.activeProfile.name}". Default task-scoped boundaries apply.
              </div>
            ) : (
              snapshot.sitePolicies.map((rule) => (
                <div
                  key={rule.origin}
                  className="p-3 rounded-lg border flex items-center justify-between gap-3 text-xs"
                  style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
                >
                  <div>
                    <div className="font-mono font-semibold">{rule.origin}</div>
                    <div className="text-[11px] text-[var(--verb-text-muted)]">
                      Access: {rule.accessLevel} · Account Read: {rule.grantAccountAccess ? 'Yes' : 'No'} · Form Prep:{' '}
                      {rule.allowFormPrep ? 'Yes' : 'No'}
                      {rule.note ? ` · ${rule.note}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await window.verbBrowser.deleteSiteAiPolicy(rule.origin);
                      await refresh();
                    }}
                    className="p-1.5 rounded hover:bg-red-500/20 text-red-400"
                    title="Delete site rule"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'audit' && (
        <div className="space-y-3">
          <div
            className="p-2.5 rounded-lg border text-[11px] text-[var(--verb-text-muted)]"
            style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
          >
            Redacted local application audit log. Passwords, OTPs, cookies, tokens, and hidden LLM reasoning are excluded. (Application-level audit log, not an OS tamper-proof forensic log.)
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={auditQuery}
              onChange={(e) => setAuditQuery(e.target.value)}
              placeholder="Search reason, origin, or task..."
              className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded border bg-transparent text-xs"
              style={{ borderColor: 'var(--verb-border)' }}
            />
            <select
              value={auditSeverity}
              onChange={(e) => setAuditSeverity(e.target.value as '' | SecuritySeverity)}
              className="px-2 py-1.5 rounded border bg-[var(--verb-surface)] text-xs"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <option value="">All severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
              <option value="info">Info</option>
            </select>
            <select
              value={auditCategory}
              onChange={(e) => setAuditCategory(e.target.value as '' | SecurityEventCategory)}
              className="px-2 py-1.5 rounded border bg-[var(--verb-surface)] text-xs"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <option value="">All categories</option>
              <option value="policy_deny">Policy Deny</option>
              <option value="origin_violation">Origin Violation</option>
              <option value="sensitive_field">Sensitive Field</option>
              <option value="consequential_gate">Consequential Gate</option>
              <option value="approval_replay">Approval Replay</option>
              <option value="stale_ref">Stale Ref / TOCTOU</option>
              <option value="lockdown">Emergency Lockdown</option>
              <option value="safe_mode">Safe Mode</option>
            </select>
            <button
              type="button"
              onClick={() => void handleFilterAudit()}
              className="px-3 py-1.5 rounded bg-[#A3E635] text-[#111111] font-semibold text-xs"
            >
              Filter
            </button>
            <button
              type="button"
              onClick={() => void handleExportAudit('markdown')}
              className="px-2.5 py-1.5 rounded border text-xs inline-flex items-center gap-1"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <Download className="w-3 h-3" /> MD
            </button>
            <button
              type="button"
              onClick={() => void handleExportAudit('json')}
              className="px-2.5 py-1.5 rounded border text-xs inline-flex items-center gap-1"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <Download className="w-3 h-3" /> JSON
            </button>
            <button
              type="button"
              onClick={async () => {
                await window.verbBrowser.clearSecurityAuditLog();
                await refresh();
              }}
              className="px-2.5 py-1.5 rounded border border-red-500/30 text-red-400 text-xs"
            >
              Clear
            </button>
          </div>

          <div className="space-y-2 max-h-[340px] overflow-y-auto">
            {auditEvents.length === 0 ? (
              <div className="text-xs text-[var(--verb-text-muted)] py-4 text-center">
                No recorded security audit events match your filter.
              </div>
            ) : (
              auditEvents.map((ev) => (
                <div
                  key={ev.eventId}
                  className="p-2.5 rounded border text-xs space-y-1"
                  style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold">
                      [{ev.severity.toUpperCase()}] {ev.category} · {ev.policyDecision}
                    </span>
                    <span className="text-[10px] font-mono text-[var(--verb-text-muted)]">
                      {new Date(ev.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-[11px]">{ev.reason}</div>
                  <div className="text-[10px] font-mono text-[var(--verb-text-muted)]">
                    Task: {ev.taskId || '—'} · Origin: {ev.origin || '—'} · Action: {ev.actionCategory}
                    {ev.automatedResponse && ev.automatedResponse !== 'none'
                      ? ` · Sentinel: ${ev.automatedResponse}`
                      : ''}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'updates' && (
        <div className="space-y-4">
          <div
            className="p-3.5 rounded-lg border space-y-1.5 text-xs"
            style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
          >
            <div className="font-semibold flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-[#A3E635]" />
              Workspace Dependency & Supply-Chain Status
            </div>
            <p className="text-[var(--verb-text-muted)]">
              Last audited: {snapshot.dependencyAuditSummary.auditedAt} · {snapshot.dependencyAuditSummary.note}
            </p>
          </div>

          <div
            className="p-3.5 rounded-lg border space-y-2.5 text-xs"
            style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
          >
            <div className="font-semibold flex items-center gap-1.5">
              <FileCheck className="w-4 h-4 text-[#A3E635]" />
              Cryptographic Release Manifest Verifier (Ed25519 + SHA-256 Anti-Rollback)
            </div>
            <p className="text-[11px] text-[var(--verb-text-muted)]">
              Verifies release metadata signatures and prevents downgrade attacks. Private signing keys are never bundled in Verb. (Note: manifest signatures verify metadata integrity and do not replace Apple Developer ID / Windows Authenticode OS signing.)
            </p>
            <textarea
              value={manifestJson}
              onChange={(e) => setManifestJson(e.target.value)}
              rows={3}
              placeholder="Paste SignedReleaseManifest JSON..."
              className="w-full p-2 rounded border bg-transparent font-mono text-[11px]"
              style={{ borderColor: 'var(--verb-border)' }}
            />
            <textarea
              value={publicKeyPem}
              onChange={(e) => setPublicKeyPem(e.target.value)}
              rows={2}
              placeholder="Paste Ed25519 SPKI Public Key PEM..."
              className="w-full p-2 rounded border bg-transparent font-mono text-[11px]"
              style={{ borderColor: 'var(--verb-border)' }}
            />
            <button
              type="button"
              onClick={() => void handleVerifyManifest()}
              className="px-3 py-1.5 rounded bg-[#A3E635] text-[#111111] font-semibold text-xs"
            >
              Verify Release Manifest
            </button>
            {manifestResult && (
              <div
                className={`p-2 rounded border text-xs ${
                  manifestResult.valid
                    ? 'border-[#A3E635]/40 text-[#A3E635]'
                    : 'border-red-500/40 text-red-400'
                }`}
              >
                {manifestResult.valid ? 'VALID: ' : 'REJECTED: '}
                {manifestResult.reason}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

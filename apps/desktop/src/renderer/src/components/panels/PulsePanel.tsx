import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  HardDrive,
  Loader2,
  Mic as MicIcon,
  Play,
  RefreshCw,
  Square,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  AiOperatingMode,
  AiProviderId,
  BrowserWindowState,
  ModelRegistryEntry,
  VerbPulseSnapshot,
} from '@verb/shared-types';
import { useBrowserStore } from '../../store/useBrowserStore.js';
import { VoiceModelCatalog } from '../VoiceModelCatalog.js';
import {
  cancelVoiceModelDownloadAction,
  deleteVoiceModelAction,
  downloadVoiceModelAction,
  refreshVoiceSnapshot,
} from '../../voice/voice-actions.js';

type PulseSubTab = 'overview' | 'models' | 'diagnostic' | 'wizard';
type StructuredDiagMode =
  | 'text'
  | 'intent'
  | 'summary'
  | 'extraction'
  | 'action_proposal'
  | 'task_plan';

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return 'Unavailable';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export function PulsePanel({ state }: { state: BrowserWindowState }) {
  const [snapshot, setSnapshot] = useState<VerbPulseSnapshot | null>(null);
  const voiceSnapshot = useBrowserStore((s) => s.voiceSnapshot);
  useEffect(() => {
    if (!voiceSnapshot) void refreshVoiceSnapshot();
  }, [voiceSnapshot]);
  const [subTab, setSubTab] = useState<PulseSubTab>('overview');
  const [refreshingHw, setRefreshingHw] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Diagnostic runner state
  const [diagPrompt, setDiagPrompt] = useState(
    'Explain in two sentences why local-first browser AI improves privacy.'
  );
  const [diagMode, setDiagMode] = useState<StructuredDiagMode>('text');
  const [diagOutput, setDiagOutput] = useState('');
  const [diagStructuredJson, setDiagStructuredJson] = useState<unknown>(null);
  const [diagActiveReqId, setDiagActiveReqId] = useState<string | null>(null);
  const [diagError, setDiagError] = useState<string | null>(null);

  // 9-step First-time Setup Wizard state
  const [wizardStep, setWizardStep] = useState<number>(1);
  const [wizardModelId, setWizardModelId] = useState<string>('');
  const [wizardTestStatus, setWizardTestStatus] = useState<'idle' | 'running' | 'passed' | 'failed'>('idle');
  const [wizardTestOutput, setWizardTestOutput] = useState('');

  const loadSnapshot = useCallback(async (withHwProbe = false) => {
    try {
      if (withHwProbe) setRefreshingHw(true);
      const next = withHwProbe
        ? await window.verbBrowser.refreshPulseHardware()
        : await window.verbBrowser.getPulseSnapshot();
      setSnapshot(next);
      if (next.hardware?.recommendedModelId && !wizardModelId) {
        setWizardModelId(next.hardware.recommendedModelId);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      if (withHwProbe) setRefreshingHw(false);
    }
  }, [wizardModelId]);

  useEffect(() => {
    void loadSnapshot(true);
    const unsubSnap = window.verbBrowser.onPulseSnapshot((next) => {
      setSnapshot(next);
    });
    const unsubChunk = window.verbBrowser.onDiagnosticChunk((ev) => {
      if (ev.phase === 'delta') {
        if (ev.delta) {
          setDiagOutput((prev) => prev + ev.delta);
          setWizardTestOutput((prev) => prev + ev.delta);
        }
        return;
      }
      if (ev.phase === 'done') {
        if (ev.fullText) setDiagOutput(ev.fullText);
        setDiagStructuredJson(ev.structuredJson ?? null);
        setDiagActiveReqId(null);
        setDiagError(null);
        if (wizardTestStatus === 'running') {
          setWizardTestStatus('passed');
        }
        void loadSnapshot(false);
        return;
      }
      if (ev.phase === 'cancelled') {
        setDiagActiveReqId(null);
        setDiagError(ev.error || 'Generation stopped.');
        if (wizardTestStatus === 'running') setWizardTestStatus('idle');
        return;
      }
      if (ev.phase === 'error') {
        setDiagActiveReqId(null);
        setDiagError(ev.error || 'Inference error');
        if (wizardTestStatus === 'running') setWizardTestStatus('failed');
      }
    });
    return () => {
      unsubSnap();
      unsubChunk();
    };
  }, [loadSnapshot, wizardTestStatus]);

  const hw = snapshot?.hardware ?? null;
  const settings = snapshot?.settings;
  const status = snapshot?.runtimeStatus;

  const installedEmbedded = snapshot?.installedModels ?? [];
  const ollamaModels = hw?.ollamaBackend.models ?? [];

  const availableModelsForSelect = useMemo(() => {
    if (!settings) return [];
    if (settings.selectedProvider === 'ollama') {
      return ollamaModels.map((m) => ({ id: m.name, label: `${m.name} (${m.quantization || 'Ollama'})` }));
    }
    return installedEmbedded.map((m) => ({
      id: m.id,
      label: `${m.displayName} (${formatBytes(m.sizeBytes)})`,
    }));
  }, [settings, ollamaModels, installedEmbedded]);

  const handleToggleAi = async () => {
    if (!settings) return;
    setErrorBanner(null);
    setBusyAction('toggle-ai');
    try {
      const next = await window.verbBrowser.updateAiSettings({ aiEnabled: !settings.aiEnabled });
      setSnapshot(next);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpdateProvider = async (provider: AiProviderId) => {
    setErrorBanner(null);
    const defaultModel =
      provider === 'ollama'
        ? ollamaModels[0]?.name ?? null
        : installedEmbedded[0]?.id ?? null;
    try {
      const next = await window.verbBrowser.updateAiSettings({
        selectedProvider: provider,
        selectedModelId: defaultModel,
      });
      setSnapshot(next);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownloadModel = async (entry: ModelRegistryEntry) => {
    setErrorBanner(null);
    try {
      const res = await window.verbBrowser.startModelDownload(entry.id);
      setSnapshot(res.snapshot);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleLoadSelected = async (modelId: string, provider: AiProviderId) => {
    setErrorBanner(null);
    setBusyAction(`load:${modelId}`);
    try {
      const res = await window.verbBrowser.loadAiModel(modelId, provider);
      setSnapshot(res.snapshot);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunDiagnostic = async () => {
    if (!diagPrompt.trim()) return;
    setDiagError(null);
    setDiagOutput('');
    setDiagStructuredJson(null);
    try {
      const res = await window.verbBrowser.startDiagnosticPrompt({
        prompt: diagPrompt.trim(),
        modelId: settings?.selectedModelId ?? undefined,
        provider: settings?.selectedProvider,
        structuredMode: diagMode,
      });
      setDiagActiveReqId(res.requestId);
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStopDiagnostic = async () => {
    if (!diagActiveReqId) return;
    await window.verbBrowser.cancelDiagnosticPrompt(diagActiveReqId);
  };

  const wizardSelectedRegistry = useMemo(
    () =>
      snapshot?.registry.find((r) => r.id === (wizardModelId || hw?.recommendedModelId)) ??
      snapshot?.registry[0] ??
      null,
    [snapshot?.registry, wizardModelId, hw?.recommendedModelId]
  );

  const wizardActiveDownload = useMemo(() => {
    if (!wizardSelectedRegistry || !snapshot) return null;
    return (
      snapshot.downloads.find((d) => d.modelId === wizardSelectedRegistry.id) ?? null
    );
  }, [snapshot, wizardSelectedRegistry]);

  const wizardIsInstalled = Boolean(
    wizardSelectedRegistry &&
      installedEmbedded.some((m) => m.id === wizardSelectedRegistry.id)
  );

  const runWizardVerificationTest = async () => {
    if (!wizardSelectedRegistry && ollamaModels.length === 0) return;
    setWizardTestStatus('running');
    setWizardTestOutput('');
    setDiagError(null);
    const useOllama = settings?.selectedProvider === 'ollama' && ollamaModels.length > 0;
    const testModel = useOllama
      ? settings?.selectedModelId || ollamaModels[0]!.name
      : wizardSelectedRegistry?.id || installedEmbedded[0]?.id;
    if (!testModel) {
      setWizardTestStatus('failed');
      setDiagError('No installed model available to verify.');
      return;
    }
    try {
      await window.verbBrowser.updateAiSettings({
        aiEnabled: true,
        selectedProvider: useOllama ? 'ollama' : 'embedded',
        selectedModelId: testModel,
      });
      const res = await window.verbBrowser.startDiagnosticPrompt({
        prompt: 'Reply with a short greeting confirming Verb local inference is ready.',
        modelId: testModel,
        provider: useOllama ? 'ollama' : 'embedded',
        structuredMode: 'text',
      });
      setDiagActiveReqId(res.requestId);
    } catch (err) {
      setWizardTestStatus('failed');
      setDiagError(err instanceof Error ? err.message : String(err));
    }
  };

  if (!snapshot || !settings || !status) {
    return (
      <div className="flex items-center gap-2 text-xs text-[var(--verb-text-muted)] py-8">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading Verb Pulse...
      </div>
    );
  }

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#A3E635]" />
            Verb Pulse — Local AI Runtime &amp; Model Center
          </h3>
          <p className="text-[var(--verb-text-muted)]">
            Zero subscriptions, local-first inference inside isolated UtilityProcess / loopback Ollama.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadSnapshot(true)}
            disabled={refreshingHw}
            className="h-7 px-2.5 rounded border inline-flex items-center gap-1.5 hover:bg-[var(--verb-surface-elevated)]"
            style={{ borderColor: 'var(--verb-border)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingHw ? 'animate-spin' : ''}`} />
            Detect Hardware
          </button>
          <button
            type="button"
            onClick={() => {
              setWizardStep(1);
              setSubTab('wizard');
            }}
            className="h-7 px-2.5 rounded border inline-flex items-center gap-1.5 hover:bg-[var(--verb-surface-elevated)]"
            style={{ borderColor: 'var(--verb-border)' }}
          >
            <Zap className="w-3.5 h-3.5 text-[#A3E635]" /> AI Setup Wizard
          </button>
          <button
            type="button"
            disabled={state.isPrivateWindow || busyAction === 'toggle-ai'}
            onClick={() => void handleToggleAi()}
            className={`h-7 px-3 rounded font-semibold ${
              settings.aiEnabled
                ? 'bg-[#A3E635] text-[#111111]'
                : 'border text-[var(--verb-text)]'
            }`}
            style={settings.aiEnabled ? undefined : { borderColor: 'var(--verb-border)' }}
          >
            {settings.aiEnabled ? 'AI Enabled' : 'AI Disabled'}
          </button>
        </div>
      </div>

      {state.isPrivateWindow && (
        <div className="p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-300">
          Private Window active: AI settings and diagnostic generation are locked to protect session privacy.
        </div>
      )}

      {errorBanner && (
        <div className="p-2.5 rounded-lg border border-red-500/40 bg-red-500/10 text-red-300 flex items-center justify-between">
          <span>{errorBanner}</span>
          <button type="button" onClick={() => setErrorBanner(null)} className="underline ml-2">
            Dismiss
          </button>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 border-b pb-2" style={{ borderColor: 'var(--verb-border)' }}>
        {(
          [
            ['overview', 'Overview & Hardware'],
            ['models', 'Models & Downloads'],
            ['diagnostic', 'Diagnostic Runner'],
            ['wizard', 'Setup Wizard (Optional)'],
          ] as Array<[PulseSubTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`px-3 py-1.5 rounded-md font-medium ${
              subTab === id
                ? 'bg-[#A3E635] text-[#111111] font-semibold'
                : 'text-[var(--verb-text-muted)] hover:bg-[var(--verb-surface-elevated)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Live Status Summary Strip */}
      <div
        className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-lg border"
        style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
      >
        <div>
          <div className="text-[10px] uppercase text-[var(--verb-text-muted)]">Provider</div>
          <div className="font-mono font-medium">
            {settings.selectedProvider === 'embedded' ? 'Embedded (llama.cpp)' : 'Ollama Loopback'}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase text-[var(--verb-text-muted)]">Loaded Model</div>
          <div className="font-mono truncate">{status.loadedModelId || 'None loaded'}</div>
        </div>
        <div>
          <div className="text-[10px] uppercase text-[var(--verb-text-muted)]">Worker Status</div>
          <div className="font-mono">
            {status.workerState} · crashes: {status.workerCrashCount}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase text-[var(--verb-text-muted)]">Model Storage</div>
          <div className="font-mono">{formatBytes(status.storageUsedBytes)}</div>
        </div>
      </div>

      {/* TAB 1: OVERVIEW & HARDWARE */}
      {subTab === 'overview' && (
        <div className="space-y-4">
          <section
            className="p-3 rounded-lg border space-y-2.5"
            style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-[#A3E635]" /> Hardware &amp; Backend Capabilities
              </span>
              <span className="font-mono text-[10px] text-[var(--verb-text-muted)]">
                {hw ? `${hw.platform}-${hw.arch} · ${hw.powerState.source}` : 'Probing...'}
              </span>
            </div>

            {hw ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                <div className="p-2 rounded border" style={{ borderColor: 'var(--verb-border)' }}>
                  <div className="text-[var(--verb-text-muted)]">CPU &amp; Memory</div>
                  <div className="font-medium mt-0.5">{hw.cpuModel}</div>
                  <div className="font-mono mt-0.5">
                    {hw.logicalCores} logical cores · RAM: {formatBytes(hw.totalMemoryBytes)} (Free:{' '}
                    {formatBytes(hw.freeMemoryBytes)})
                  </div>
                  <div className="font-mono mt-0.5">
                    Disk Free: {formatBytes(hw.diskAvailableBytes)}
                  </div>
                </div>

                <div className="p-2 rounded border" style={{ borderColor: 'var(--verb-border)' }}>
                  <div className="text-[var(--verb-text-muted)]">
                    Display GPU Hardware vs. Verified Acceleration
                  </div>
                  <div className="font-medium mt-0.5">
                    {hw.gpus.length > 0
                      ? hw.gpus.map((g) => `${g.name}${g.vramMB ? ` (${g.vramMB} MB)` : ''}`).join(', ')
                      : 'No discrete GPU reported'}
                  </div>
                  <div className="font-mono mt-1 text-[#A3E635]">
                    {hw.embeddedBackend.accelerationSummary}
                  </div>
                </div>
              </div>
            ) : null}

            {hw && hw.compatibilityNotes.length > 0 && (
              <div className="text-[11px] text-[var(--verb-text-muted)] space-y-0.5">
                {hw.compatibilityNotes.map((n, i) => (
                  <div key={i}>• {n}</div>
                ))}
              </div>
            )}
          </section>

          <section
            className="p-3 rounded-lg border space-y-3"
            style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
          >
            <div className="font-semibold">Inference Provider &amp; Operating Mode</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={state.isPrivateWindow}
                onClick={() => void handleUpdateProvider('embedded')}
                className={`p-2.5 rounded-lg border text-left ${
                  settings.selectedProvider === 'embedded' ? 'border-[#A3E635]' : ''
                }`}
                style={{ borderColor: settings.selectedProvider === 'embedded' ? '#A3E635' : 'var(--verb-border)' }}
              >
                <div className="font-semibold">Embedded Runtime (`node-llama-cpp`)</div>
                <div className="text-[11px] text-[var(--verb-text-muted)]">
                  {hw?.embeddedBackend.available
                    ? `Isolated UtilityProcess · ${installedEmbedded.length} GGUF installed`
                    : hw?.embeddedBackend.blockerReason || 'Unavailable'}
                </div>
              </button>

              <button
                type="button"
                disabled={state.isPrivateWindow}
                onClick={() => void handleUpdateProvider('ollama')}
                className="p-2.5 rounded-lg border text-left"
                style={{ borderColor: settings.selectedProvider === 'ollama' ? '#A3E635' : 'var(--verb-border)' }}
              >
                <div className="font-semibold">Optional Ollama Adapter (`127.0.0.1:11434`)</div>
                <div className="text-[11px] text-[var(--verb-text-muted)]">
                  {hw?.ollamaBackend.available
                    ? `Connected · ${hw.ollamaBackend.models.length} local model(s) discovered`
                    : hw?.ollamaBackend.error || 'Not running'}
                </div>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {snapshot.performanceProfiles.map((prof) => (
                <button
                  key={prof.id}
                  type="button"
                  disabled={state.isPrivateWindow}
                  onClick={() =>
                    void window.verbBrowser
                      .updateAiSettings({ operatingMode: prof.id as AiOperatingMode })
                      .then(setSnapshot)
                  }
                  className="p-2.5 rounded-lg border text-left space-y-1"
                  style={{
                    borderColor:
                      settings.operatingMode === prof.id ? '#A3E635' : 'var(--verb-border)',
                  }}
                >
                  <div className="font-semibold">{prof.label}</div>
                  <div className="text-[10px] text-[var(--verb-text-muted)]">{prof.description}</div>
                  <div className="font-mono text-[10px]">
                    ctx {prof.contextLength} · {prof.cpuThreads}T · unload {prof.idleUnloadMinutes}m
                  </div>
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.enableThinking}
                disabled={state.isPrivateWindow}
                onChange={(e) =>
                  void window.verbBrowser
                    .updateAiSettings({ enableThinking: e.target.checked })
                    .then(setSnapshot)
                }
              />
              <span>
                Enable extended reasoning tokens (`thinking` — slower, off by default for faster responses)
              </span>
            </label>
          </section>
        </div>
      )}

      {/* TAB 2: MODELS & DOWNLOADS */}
      {subTab === 'models' && (
        <div className="space-y-4">
          <section
            className="p-3 rounded-lg border space-y-2"
            style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold flex items-center gap-1.5">
                  <MicIcon className="w-3.5 h-3.5 text-[#A3E635]" /> Voice Models — Local Speech
                  Recognition (Whisper / MIT)
                </div>
                <div className="text-[11px] text-[var(--verb-text-muted)]">
                  Profile-scoped local speech models with size + SHA-256 verification. No paid
                  speech APIs; voice works offline once a verified model is present locally.
                </div>
              </div>
              <button
                type="button"
                onClick={() => void refreshVoiceSnapshot()}
                className="h-7 w-7 inline-flex items-center justify-center rounded-md border shrink-0"
                style={{ borderColor: 'var(--verb-border)' }}
                title="Refresh voice models"
                aria-label="Refresh voice models"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
            {voiceSnapshot ? (
              <VoiceModelCatalog
                catalog={voiceSnapshot.modelCatalog}
                installed={voiceSnapshot.installedModels}
                downloads={voiceSnapshot.downloads}
                disabled={
                  voiceSnapshot.isPrivateWindow ||
                  voiceSnapshot.safeMode ||
                  voiceSnapshot.lockdownActive ||
                  !voiceSnapshot.settings.enabled
                }
                disabledReason={
                  voiceSnapshot.isPrivateWindow
                    ? 'Voice models are disabled in Private Windows.'
                    : voiceSnapshot.safeMode || voiceSnapshot.lockdownActive
                      ? 'Voice models are disabled during Safe Mode / Emergency Lockdown.'
                      : !voiceSnapshot.settings.enabled
                        ? 'Enable Voice in the Verb Voice panel to manage models.'
                        : undefined
                }
                onDownload={(modelId) => void downloadVoiceModelAction(modelId)}
                onCancel={(modelId) => void cancelVoiceModelDownloadAction(modelId)}
                onDelete={(modelId) => void deleteVoiceModelAction(modelId)}
              />
            ) : (
              <div className="text-[11px] text-[var(--verb-text-muted)]">
                Loading local voice model status…
              </div>
            )}
          </section>

          {snapshot.downloads.length > 0 && (
            <section
              className="p-3 rounded-lg border space-y-2"
              style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
            >
              <div className="font-semibold">Model Downloads</div>
              {snapshot.downloads.map((dl) => {
                const pct =
                  dl.totalBytes > 0
                    ? Math.min(100, Math.round((dl.receivedBytes / dl.totalBytes) * 100))
                    : 0;
                return (
                  <div
                    key={dl.id}
                    className="p-2.5 rounded border space-y-1.5"
                    style={{ borderColor: 'var(--verb-border)' }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{dl.displayName}</span>
                      <span className="font-mono text-[10px] uppercase">{dl.status} ({pct}%)</span>
                    </div>
                    <div className="h-1.5 rounded bg-[var(--verb-surface-elevated)] overflow-hidden">
                      <div className="h-full bg-[#A3E635]" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-[var(--verb-text-muted)]">
                      <span>
                        {formatBytes(dl.receivedBytes)} / {formatBytes(dl.totalBytes)}
                        {dl.speedBytesPerSec > 0 ? ` · ${formatBytes(dl.speedBytesPerSec)}/s` : ''}
                      </span>
                      <div className="flex gap-1.5">
                        {dl.status === 'downloading' && (
                          <button
                            type="button"
                            onClick={() => void window.verbBrowser.controlModelDownload(dl.id, 'pause').then((r) => setSnapshot(r.snapshot))}
                            className="px-2 py-0.5 rounded border"
                            style={{ borderColor: 'var(--verb-border)' }}
                          >
                            Pause
                          </button>
                        )}
                        {(dl.status === 'paused' || dl.status === 'failed') && (
                          <button
                            type="button"
                            onClick={() => void window.verbBrowser.controlModelDownload(dl.id, 'resume').then((r) => setSnapshot(r.snapshot))}
                            className="px-2 py-0.5 rounded border"
                            style={{ borderColor: 'var(--verb-border)' }}
                          >
                            Resume
                          </button>
                        )}
                        {dl.status !== 'completed' && (
                          <button
                            type="button"
                            onClick={() => void window.verbBrowser.controlModelDownload(dl.id, 'cancel').then((r) => setSnapshot(r.snapshot))}
                            className="px-2 py-0.5 rounded border text-red-400"
                            style={{ borderColor: 'var(--verb-border)' }}
                          >
                            Cancel
                          </button>
                        )}
                        {(dl.status === 'completed' || dl.status === 'cancelled' || dl.status === 'failed') && (
                          <button
                            type="button"
                            onClick={() => void window.verbBrowser.controlModelDownload(dl.id, 'dismiss').then((r) => setSnapshot(r.snapshot))}
                            className="px-2 py-0.5 rounded border"
                            style={{ borderColor: 'var(--verb-border)' }}
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                    {dl.error && <div className="text-red-400 text-[10px]">{dl.error}</div>}
                  </div>
                );
              })}
            </section>
          )}

          {/* Installed Embedded Models + Discovered Ollama Models */}
          <section
            className="p-3 rounded-lg border space-y-2"
            style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-[#A3E635]" /> Installed Local Models
              </span>
              {status.loadedModelId && (
                <button
                  type="button"
                  onClick={() => void window.verbBrowser.unloadAiModel().then(setSnapshot)}
                  className="px-2.5 py-1 rounded border text-[11px]"
                  style={{ borderColor: 'var(--verb-border)' }}
                >
                  Unload ({status.loadedModelId})
                </button>
              )}
            </div>

            {installedEmbedded.length === 0 && ollamaModels.length === 0 ? (
              <div className="text-[var(--verb-text-muted)] py-2">
                No embedded GGUF or Ollama models detected yet. Download a verified GGUF model below or start Ollama locally.
              </div>
            ) : (
              <div className="space-y-1.5">
                {installedEmbedded.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between p-2 rounded border"
                    style={{ borderColor: 'var(--verb-border)' }}
                  >
                    <div>
                      <div className="font-medium">
                        {m.displayName}{' '}
                        <span className="text-[10px] font-mono text-[#A3E635]">[Embedded GGUF]</span>
                      </div>
                      <div className="text-[10px] text-[var(--verb-text-muted)] font-mono">
                        {formatBytes(m.sizeBytes)} · {m.quantization} · {m.license}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!settings.aiEnabled || busyAction === `load:${m.id}`}
                        onClick={() => void handleLoadSelected(m.id, 'embedded')}
                        className="px-2 py-1 rounded bg-[#A3E635] text-[#111111] font-semibold"
                      >
                        {status.loadedModelId === m.id ? 'Loaded' : 'Load'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void window.verbBrowser
                            .deleteAiModel(m.id)
                            .then((r) => setSnapshot(r.snapshot))
                        }
                        className="p-1.5 rounded border text-red-400"
                        style={{ borderColor: 'var(--verb-border)' }}
                        title="Delete GGUF file"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}

                {ollamaModels.map((om) => (
                  <div
                    key={`ol-${om.name}`}
                    className="flex items-center justify-between p-2 rounded border"
                    style={{ borderColor: 'var(--verb-border)' }}
                  >
                    <div>
                      <div className="font-medium">
                        {om.name}{' '}
                        <span className="text-[10px] font-mono text-sky-400">[Ollama Local]</span>
                      </div>
                      <div className="text-[10px] text-[var(--verb-text-muted)] font-mono">
                        {formatBytes(om.sizeBytes)} · {om.quantization || 'unknown quant'} ·{' '}
                        {om.vramBytes > 0 ? `VRAM: ${formatBytes(om.vramBytes)}` : 'CPU runner'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void window.verbBrowser
                            .updateAiSettings({
                              aiEnabled: true,
                              selectedProvider: 'ollama',
                              selectedModelId: om.name,
                            })
                            .then(setSnapshot)
                        }
                        className="px-2 py-1 rounded border"
                        style={{ borderColor: 'var(--verb-border)' }}
                      >
                        {settings.selectedModelId === om.name && settings.selectedProvider === 'ollama'
                          ? 'Selected'
                          : 'Select'}
                      </button>
                      <button
                        type="button"
                        disabled={!settings.aiEnabled || busyAction === `load:${om.name}`}
                        onClick={() => void handleLoadSelected(om.name, 'ollama')}
                        className="px-2 py-1 rounded bg-[#A3E635] text-[#111111] font-semibold"
                      >
                        {status.loadedModelId === om.name ? 'Warm' : 'Warm Load'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Curated Verified Registry */}
          <section
            className="p-3 rounded-lg border space-y-2"
            style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
          >
            <div className="font-semibold">Curated Verified Model Catalog (Apache-2.0, Hugging Face HTTPS + SHA-256)</div>
            <div className="space-y-2">
              {snapshot.registry.map((entry) => {
                const isInstalled = installedEmbedded.some((m) => m.id === entry.id);
                const isRec = hw?.recommendedModelId === entry.id;
                const activeDl = snapshot.downloads.find(
                  (d) => d.modelId === entry.id && (d.status === 'downloading' || d.status === 'verifying')
                );
                return (
                  <div
                    key={entry.id}
                    className="p-2.5 rounded border flex flex-wrap items-center justify-between gap-2"
                    style={{ borderColor: isRec ? '#A3E635' : 'var(--verb-border)' }}
                  >
                    <div className="space-y-0.5 max-w-xl">
                      <div className="font-medium flex items-center gap-1.5">
                        {entry.displayName}
                        {isRec && (
                          <span className="px-1.5 py-0.5 rounded bg-[#A3E635] text-[#111111] text-[10px] font-semibold">
                            Recommended
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-[var(--verb-text-muted)]">
                        {entry.publisher} · {entry.license} · {formatBytes(entry.downloadSizeBytes)} · Min RAM:{' '}
                        {entry.recommendedMinRamGB} GB · {entry.tier.toUpperCase()}
                      </div>
                      <div className="text-[10px] font-mono text-[var(--verb-text-muted)]">
                        SHA-256: {entry.sha256.slice(0, 16)}… · Languages: {entry.supportedLanguages.join(', ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isInstalled || Boolean(activeDl)}
                      onClick={() => void handleDownloadModel(entry)}
                      className="h-7 px-3 rounded border inline-flex items-center gap-1.5 disabled:opacity-50"
                      style={{ borderColor: 'var(--verb-border)' }}
                    >
                      <Download className="w-3.5 h-3.5" />
                      {isInstalled ? 'Installed' : activeDl ? 'Downloading…' : 'Download'}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: RESTRICTED DIAGNOSTIC RUNNER */}
      {subTab === 'diagnostic' && (
        <div className="space-y-3">
          <div
            className="p-2.5 rounded-lg border text-[11px] flex items-center gap-2"
            style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
          >
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Diagnostic Console Only: Prompts never include webpage DOM, browsing history, cookies, or browser control. Action/plan modes output validated JSON proposals only.
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              value={settings.selectedModelId || ''}
              disabled={state.isPrivateWindow || availableModelsForSelect.length === 0}
              onChange={(e) =>
                void window.verbBrowser
                  .updateAiSettings({ selectedModelId: e.target.value || null })
                  .then(setSnapshot)
              }
              className="flex-1 min-w-[200px] h-8 px-2 rounded border bg-transparent"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              {availableModelsForSelect.length === 0 ? (
                <option value="">No installed models for {settings.selectedProvider}</option>
              ) : (
                availableModelsForSelect.map((m) => (
                  <option key={m.id} value={m.id} className="bg-[#111111]">
                    {m.label}
                  </option>
                ))
              )}
            </select>

            <select
              value={diagMode}
              onChange={(e) => setDiagMode(e.target.value as StructuredDiagMode)}
              className="h-8 px-2 rounded border bg-transparent"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <option value="text" className="bg-[#111111]">Free-form Text Stream</option>
              <option value="intent" className="bg-[#111111]">Structured: Intent JSON</option>
              <option value="summary" className="bg-[#111111]">Structured: Summary JSON</option>
              <option value="extraction" className="bg-[#111111]">Structured: Extraction JSON</option>
              <option value="action_proposal" className="bg-[#111111]">Structured: Action Proposal Only</option>
              <option value="task_plan" className="bg-[#111111]">Structured: Task Plan Proposal</option>
            </select>
          </div>

          <textarea
            value={diagPrompt}
            onChange={(e) => setDiagPrompt(e.target.value)}
            rows={3}
            placeholder="Enter diagnostic prompt..."
            className="w-full p-2.5 rounded-lg border bg-transparent outline-none focus:border-[#A3E635]"
            style={{ borderColor: 'var(--verb-border)' }}
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={Boolean(diagActiveReqId) || state.isPrivateWindow || !settings.aiEnabled}
              onClick={() => void handleRunDiagnostic()}
              className="h-8 px-3 rounded bg-[#A3E635] text-[#111111] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" /> Start Local Generation
            </button>
            <button
              type="button"
              disabled={!diagActiveReqId}
              onClick={() => void handleStopDiagnostic()}
              className="h-8 px-3 rounded border inline-flex items-center gap-1.5 disabled:opacity-40"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <Square className="w-3.5 h-3.5 text-red-400" /> Stop
            </button>
          </div>

          {diagError && (
            <div className="p-2.5 rounded border border-red-500/40 bg-red-500/10 text-red-300">
              {diagError}
            </div>
          )}

          <div
            className="p-3 rounded-lg border min-h-[110px] whitespace-pre-wrap font-mono text-[11px]"
            style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
          >
            {diagOutput || (diagActiveReqId ? 'Streaming local tokens...' : 'Output appears here.')}
          </div>

          {diagStructuredJson !== null && (
            <pre
              className="p-3 rounded-lg border overflow-x-auto text-[11px] font-mono text-[#A3E635]"
              style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
            >
              {JSON.stringify(diagStructuredJson, null, 2)}
            </pre>
          )}

          {status.lastStats && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-2.5 rounded border font-mono text-[10px]" style={{ borderColor: 'var(--verb-border)' }}>
              <div>Load: {status.lastStats.coldLoadMs} ms</div>
              <div>TTFT: {status.lastStats.ttftMs ?? '—'} ms</div>
              <div>Tokens: {status.lastStats.generatedTokens}</div>
              <div>Speed: {status.lastStats.tokensPerSec ?? '—'} tok/s</div>
              <div>Total: {status.lastStats.totalDurationMs} ms</div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: OPTIONAL 9-STEP SETUP WIZARD */}
      {subTab === 'wizard' && (
        <div
          className="p-4 rounded-lg border space-y-4"
          style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Optional First-Time Local AI Setup (Step {wizardStep} of 9)</span>
            <button
              type="button"
              onClick={() =>
                void window.verbBrowser
                  .updateAiSettings({ setupSkipped: true })
                  .then((next) => {
                    setSnapshot(next);
                    setSubTab('overview');
                  })
              }
              className="text-[11px] underline text-[var(--verb-text-muted)]"
            >
              Skip AI Setup / Configure Later
            </button>
          </div>

          {wizardStep === 1 && (
            <div className="space-y-2">
              <div className="font-medium">1. Local AI Explanation</div>
              <p className="text-[var(--verb-text-muted)]">
                Verb runs open-weight models directly on your device with ₹0 subscription fees, no registration, and zero default external data transmission. Traditional web browsing continues working at full speed even if AI stays disabled.
              </p>
            </div>
          )}

          {wizardStep === 2 && (
            <div className="space-y-2">
              <div className="font-medium">2. Hardware Detection</div>
              <p className="text-[var(--verb-text-muted)]">
                Detected: {hw?.cpuModel} ({hw?.logicalCores} threads), {formatBytes(hw?.totalMemoryBytes)} RAM, Free Disk {formatBytes(hw?.diskAvailableBytes)}. Acceleration: {hw?.embeddedBackend.accelerationSummary}.
              </p>
              <button
                type="button"
                onClick={() => void loadSnapshot(true)}
                className="h-7 px-2.5 rounded border"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                Re-scan Hardware &amp; Ollama
              </button>
            </div>
          )}

          {wizardStep === 3 && (
            <div className="space-y-2">
              <div className="font-medium">3. Choose Runtime or Recommended Candidate</div>
              {hw?.ollamaBackend.available && ollamaModels.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    void window.verbBrowser
                      .updateAiSettings({
                        aiEnabled: true,
                        selectedProvider: 'ollama',
                        selectedModelId: ollamaModels[0]!.name,
                      })
                      .then((s) => {
                        setSnapshot(s);
                        setWizardStep(8);
                      })
                  }
                  className="px-3 py-1.5 rounded border border-sky-500/50 text-sky-300"
                >
                  Use existing local Ollama model ({ollamaModels[0]!.name})
                </button>
              )}
              <select
                value={wizardSelectedRegistry?.id || ''}
                onChange={(e) => setWizardModelId(e.target.value)}
                className="w-full h-8 px-2 rounded border bg-transparent"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                {snapshot.registry.map((r) => (
                  <option key={r.id} value={r.id} className="bg-[#111111]">
                    {r.displayName} {hw?.recommendedModelId === r.id ? '(Recommended)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {wizardStep === 4 && wizardSelectedRegistry && (
            <div className="space-y-1">
              <div className="font-medium">4. Actual Download Size &amp; Storage</div>
              <p>
                Model: <strong>{wizardSelectedRegistry.displayName}</strong> requires{' '}
                <strong>{formatBytes(wizardSelectedRegistry.downloadSizeBytes)}</strong> download and{' '}
                {wizardSelectedRegistry.recommendedMinRamGB} GB system RAM (Available disk:{' '}
                {formatBytes(hw?.diskAvailableBytes)}).
              </p>
            </div>
          )}

          {wizardStep === 5 && wizardSelectedRegistry && (
            <div className="space-y-1">
              <div className="font-medium">5. Publisher, License &amp; Integrity Manifest</div>
              <p>Publisher: {wizardSelectedRegistry.publisher}</p>
              <p>License: {wizardSelectedRegistry.requiredNotice}</p>
              <p className="font-mono text-[10px] break-all">
                Verified SHA-256: {wizardSelectedRegistry.sha256}
              </p>
            </div>
          )}

          {wizardStep === 6 && wizardSelectedRegistry && (
            <div className="space-y-2">
              <div className="font-medium">6. Confirm Verified Download</div>
              <p className="text-[var(--verb-text-muted)]">
                Click Confirm to download from Hugging Face HTTPS and verify SHA-256 automatically, or skip setup.
              </p>
              <button
                type="button"
                disabled={wizardIsInstalled}
                onClick={() => {
                  void handleDownloadModel(wizardSelectedRegistry);
                  setWizardStep(7);
                }}
                className="h-8 px-3 rounded bg-[#A3E635] text-[#111111] font-semibold"
              >
                {wizardIsInstalled ? 'Already Installed — Continue' : 'Confirm & Download Model'}
              </button>
            </div>
          )}

          {wizardStep === 7 && (
            <div className="space-y-2">
              <div className="font-medium">7. Download &amp; SHA-256 Verification Progress</div>
              {wizardIsInstalled ? (
                <div className="text-[#A3E635] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> Model installed and SHA-256 verified!
                </div>
              ) : wizardActiveDownload ? (
                <div className="space-y-1">
                  <div>
                    Status: {wizardActiveDownload.status} (
                    {formatBytes(wizardActiveDownload.receivedBytes)} /{' '}
                    {formatBytes(wizardActiveDownload.totalBytes)})
                  </div>
                  {wizardActiveDownload.error && (
                    <div className="text-red-400">{wizardActiveDownload.error}</div>
                  )}
                </div>
              ) : (
                <div className="text-[var(--verb-text-muted)]">No active download. Go back to confirm download.</div>
              )}
            </div>
          )}

          {wizardStep === 8 && (
            <div className="space-y-2">
              <div className="font-medium">8. Load &amp; Verify Real Local Inference</div>
              <button
                type="button"
                disabled={wizardTestStatus === 'running'}
                onClick={() => void runWizardVerificationTest()}
                className="h-8 px-3 rounded bg-[#A3E635] text-[#111111] font-semibold"
              >
                {wizardTestStatus === 'running' ? 'Testing Local Model...' : 'Run Readiness Test'}
              </button>
              {wizardTestOutput && (
                <div className="p-2 rounded border font-mono text-[11px]" style={{ borderColor: 'var(--verb-border)' }}>
                  {wizardTestOutput}
                </div>
              )}
              {diagError && <div className="text-red-400">{diagError}</div>}
            </div>
          )}

          {wizardStep === 9 && (
            <div className="space-y-2">
              <div className="font-medium">9. Setup Readiness Report</div>
              <p>
                Provider: <strong>{settings.selectedProvider}</strong> · Model:{' '}
                <strong>{settings.selectedModelId || 'None'}</strong> · Last check:{' '}
                <strong>{wizardTestStatus}</strong>.
              </p>
              <button
                type="button"
                onClick={() =>
                  void window.verbBrowser
                    .updateAiSettings({ setupCompleted: true, setupSkipped: false })
                    .then((s) => {
                      setSnapshot(s);
                      setSubTab('overview');
                    })
                }
                className="h-8 px-3 rounded bg-[#A3E635] text-[#111111] font-semibold"
              >
                Finish Setup
              </button>
            </div>
          )}

          <div className="flex justify-between pt-2 border-t" style={{ borderColor: 'var(--verb-border)' }}>
            <button
              type="button"
              disabled={wizardStep <= 1}
              onClick={() => setWizardStep((s) => Math.max(1, s - 1))}
              className="h-7 px-3 rounded border disabled:opacity-40"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              Previous
            </button>
            <button
              type="button"
              disabled={wizardStep >= 9}
              onClick={() => setWizardStep((s) => Math.min(9, s + 1))}
              className="h-7 px-3 rounded border disabled:opacity-40"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

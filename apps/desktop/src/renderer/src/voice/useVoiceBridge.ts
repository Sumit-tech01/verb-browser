import { useEffect, useRef } from 'react';
import { useBrowserStore } from '../store/useBrowserStore.js';
import { VoiceCaptureClient } from './capture-client.js';
import { VoicePlaybackClient } from './playback-client.js';

/**
 * Bridges renderer audio with the main-process local voice pipeline.
 * Capture begins only on main's `requesting_permission` state and is released
 * on end/error/private windows. TTS plays only explicit speech-chunk events.
 */
export function useVoiceBridge(): void {
  const voiceSnapshot = useBrowserStore((s) => s.voiceSnapshot);
  const captureRef = useRef<VoiceCaptureClient | null>(null);
  const playbackRef = useRef<VoicePlaybackClient | null>(null);
  if (!captureRef.current) captureRef.current = new VoiceCaptureClient();
  if (!playbackRef.current) {
    playbackRef.current = new VoicePlaybackClient((input) => {
      void window.verbBrowser
        .notifyVoicePlaybackDone(input)
        .then((snap) => useBrowserStore.getState().setVoiceSnapshot(snap))
        .catch(() => {});
    });
  }

  useEffect(() => {
    const capture = captureRef.current!;
    const playback = playbackRef.current!;
    const store = useBrowserStore.getState();

    void window.verbBrowser
      .getVoiceSnapshot()
      .then((snap) => store.setVoiceSnapshot(snap))
      .catch((err) => {
        store.setVoiceError(err instanceof Error ? err.message : String(err));
      });

    const unsub = window.verbBrowser.onVoiceEvent((event) => {
      useBrowserStore.getState().applyVoiceEvent(event);
      if (event.type === 'speech-chunk') {
        playback.enqueue(event);
      } else if (event.type === 'speech-stop') {
        playback.stop();
      } else if (event.type === 'state' && (event.state === 'ended' || event.state === 'ending')) {
        playback.stop();
      }
    });

    return () => {
      unsub();
      playback.dispose();
      void capture.stop();
    };
  }, []);

  useEffect(() => {
    const capture = captureRef.current;
    if (!capture || !voiceSnapshot) return;
    const { state, sessionId, mode, isPrivateWindow, settings } = voiceSnapshot;
    if (
      isPrivateWindow ||
      !sessionId ||
      mode === 'read_aloud' ||
      state === 'ended' ||
      state === 'ending' ||
      state === 'idle' ||
      state === 'error'
    ) {
      if (capture.activeSessionId) void capture.stop();
      return;
    }
    if (
      state === 'requesting_permission' &&
      capture.activeSessionId !== sessionId &&
      !capture.isStarting(sessionId)
    ) {
      void capture.start(sessionId, settings.inputDeviceId);
    }
  }, [voiceSnapshot]);
}

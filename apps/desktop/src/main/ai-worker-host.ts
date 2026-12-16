import { utilityProcess, type UtilityProcess } from 'electron';
import type {
  EmbeddedWorkerTransport,
  WorkerInboundMessage,
  WorkerOutboundMessage,
} from '@verb/ai-runtime';

export class ElectronUtilityWorkerTransport implements EmbeddedWorkerTransport {
  private child: UtilityProcess | null = null;
  private readonly msgHandlers = new Set<(msg: WorkerOutboundMessage) => void>();
  private readonly exitHandlers = new Set<(code: number) => void>();

  constructor(private readonly workerScriptPath: string) {}

  getPid(): number | undefined {
    return this.child?.pid;
  }

  async start(): Promise<void> {
    if (this.child) return;

    await new Promise<void>((resolve, reject) => {
      const child = utilityProcess.fork(this.workerScriptPath, [], {
        serviceName: 'verb-ai-worker',
      });
      this.child = child;

      let settled = false;
      const bootTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve();
        }
      }, 4000);

      child.on('message', (data) => {
        const msg = data as WorkerOutboundMessage;
        if (!settled && msg && msg.type === 'ready') {
          settled = true;
          clearTimeout(bootTimer);
          resolve();
        }
        for (const h of this.msgHandlers) h(msg);
      });

      child.once('exit', (code) => {
        clearTimeout(bootTimer);
        if (this.child === child) {
          this.child = null;
        }
        if (!settled) {
          settled = true;
          reject(new Error(`AI worker exited during startup with code ${code}`));
        }
        for (const h of this.exitHandlers) h(code);
      });
    });
  }

  postMessage(msg: WorkerInboundMessage): void {
    this.child?.postMessage(msg);
  }

  onMessage(handler: (msg: WorkerOutboundMessage) => void): () => void {
    this.msgHandlers.add(handler);
    return () => this.msgHandlers.delete(handler);
  }

  onExit(handler: (code: number) => void): () => void {
    this.exitHandlers.add(handler);
    return () => this.exitHandlers.delete(handler);
  }

  async terminate(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.child = null;
    try {
      child.postMessage({ type: 'dispose', id: 'dispose-exit' });
    } catch {
      // Ignore if channel already closed.
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill();
        resolve();
      }, 1500);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

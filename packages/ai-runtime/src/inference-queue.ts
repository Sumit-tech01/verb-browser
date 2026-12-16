import { AiRuntimeError } from './errors.js';

interface QueueItem<T> {
  requestId: string;
  task: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (err: Error) => void;
  cancelled: boolean;
}

export class InferenceQueue {
  private readonly pending: QueueItem<unknown>[] = [];
  private activeCount = 0;

  constructor(
    private readonly maxConcurrent = 1,
    private readonly maxQueued = 8
  ) {}

  getQueuedCount(): number {
    return this.pending.length;
  }

  getActiveCount(): number {
    return this.activeCount;
  }

  enqueue<T>(requestId: string, task: () => Promise<T>): Promise<T> {
    if (this.pending.length >= this.maxQueued) {
      return Promise.reject(
        new AiRuntimeError(
          'QUEUE_FULL',
          `Inference queue limit reached (${this.maxQueued} pending requests). Cancel or wait for active work.`
        )
      );
    }

    return new Promise<T>((resolve, reject) => {
      this.pending.push({
        requestId,
        task,
        resolve: resolve as (v: unknown) => void,
        reject,
        cancelled: false,
      });
      this.pump();
    });
  }

  cancelPending(requestId: string): boolean {
    const idx = this.pending.findIndex((item) => item.requestId === requestId);
    if (idx === -1) return false;
    const [removed] = this.pending.splice(idx, 1);
    removed?.reject(new AiRuntimeError('CANCELLED', 'Queued generation request cancelled.'));
    return true;
  }

  clearAllPending(): void {
    while (this.pending.length > 0) {
      const item = this.pending.shift();
      item?.reject(new AiRuntimeError('CANCELLED', 'Pending inference queue cleared.'));
    }
  }

  private pump(): void {
    while (this.activeCount < this.maxConcurrent && this.pending.length > 0) {
      const next = this.pending.shift();
      if (!next || next.cancelled) continue;
      this.activeCount += 1;
      void next
        .task()
        .then((res) => next.resolve(res))
        .catch((err) => next.reject(err instanceof Error ? err : new Error(String(err))))
        .finally(() => {
          this.activeCount -= 1;
          this.pump();
        });
    }
  }
}

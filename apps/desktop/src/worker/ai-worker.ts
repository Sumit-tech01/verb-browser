import { EmbeddedLlamaWorkerEngine, WorkerInboundMessageSchema } from '@verb/ai-runtime';

const port = process.parentPort;
if (!port) {
  throw new Error('Verb AI worker must run inside an Electron UtilityProcess with parentPort.');
}

const engine = new EmbeddedLlamaWorkerEngine((msg) => {
  port.postMessage(msg);
});

port.on('message', async (event) => {
  const parsed = WorkerInboundMessageSchema.safeParse(event.data);
  if (!parsed.success) {
    port.postMessage({
      type: 'error',
      code: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message || 'Invalid worker payload',
    });
    return;
  }

  await engine.handleMessage(parsed.data);
  if (parsed.data.type === 'dispose') {
    process.exit(0);
  }
});

port.postMessage({ type: 'ready' });

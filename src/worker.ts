import type { WorkerRequest, WorkerResponse, WorkerResult } from './types';

export const WORKER_WATCHDOG_MS = 4_000;

export function runComparison(request: WorkerRequest, signal?: AbortSignal): Promise<WorkerResult> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Comparison canceled.'));
      return;
    }
    const worker = new Worker(new URL('./compare.worker.ts', import.meta.url), { type: 'module' });
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      worker.terminate();
    };
    const abort = () => {
      cleanup();
      reject(new Error('Comparison canceled.'));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('The comparison worker timed out. Try smaller files. Your previous comparison and result are unchanged.'));
    }, WORKER_WATCHDOG_MS);
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      cleanup();
      if (event.data.ok) resolve(event.data.result);
      else reject(new Error(event.data.error));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      cleanup();
      reject(new Error(`Could not run the local comparison worker: ${event.message || 'reload the app and retry'}.`));
    };
    worker.onmessageerror = () => {
      cleanup();
      reject(new Error('Could not read the comparison worker result. Reload the app and retry.'));
    };
    try {
      worker.postMessage(request);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

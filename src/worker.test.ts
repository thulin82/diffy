import { afterEach, describe, expect, it, vi } from 'vitest';
import { runComparison, WORKER_WATCHDOG_MS } from './worker';

class FakeWorker {
  static current: FakeWorker;
  terminate = vi.fn();
  postMessage = vi.fn();
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string; preventDefault: () => void }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  constructor() { FakeWorker.current = this; }
}
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
describe('worker lifecycle', () => {
  it('terminates timed-out workers and rejects instead of fabricating a comparison', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
    const pending = runComparison({ kind: 'compare', left: '', right: '' });
    const assertion = expect(pending).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(WORKER_WATCHDOG_MS);
    await assertion;
    expect(FakeWorker.current.terminate).toHaveBeenCalledOnce();
  });
  it('aborts stale work and clears its watchdog', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
    const controller = new AbortController();
    const pending = runComparison({ kind: 'json', left: '{}', right: '{}' }, controller.signal);
    const assertion = expect(pending).rejects.toThrow('canceled');
    controller.abort();
    await assertion;
    expect(FakeWorker.current.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('surfaces worker-reported errors and terminates', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const pending = runComparison({ kind: 'json', left: 'invalid', right: '{}' });
    FakeWorker.current.onmessage?.({ data: { ok: false, error: 'Invalid JSON' } });
    await expect(pending).rejects.toThrow('Invalid JSON');
    expect(FakeWorker.current.terminate).toHaveBeenCalledOnce();
  });
});

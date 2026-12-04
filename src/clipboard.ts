export function readClipboardText(signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !navigator.clipboard?.readText) {
      reject(new Error('Clipboard reading is unavailable in this browser. Use Edit text and paste manually.'));
      return;
    }
    if (signal.aborted) { reject(new DOMException('Canceled', 'AbortError')); return; }
    const cleanup = () => { window.clearTimeout(timer); signal.removeEventListener('abort', abort); };
    const abort = () => { cleanup(); reject(new DOMException('Canceled', 'AbortError')); };
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('Clipboard reading timed out. Use Edit text to paste manually, or allow clipboard access and retry.'));
    }, 10_000);
    signal.addEventListener('abort', abort, { once: true });
    try {
      navigator.clipboard.readText().then(
        (text) => { cleanup(); resolve(text); },
        (failure: unknown) => {
          cleanup();
          reject(new Error(`Could not read clipboard text: ${failure instanceof Error ? failure.message : String(failure)}. Allow clipboard access if supported, or use Edit text and paste manually.`));
        },
      );
    } catch (failure) {
      cleanup();
      reject(new Error(`Could not read clipboard text: ${failure instanceof Error ? failure.message : String(failure)}. Use Edit text and paste manually.`));
    }
  });
}

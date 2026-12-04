import { checkDeadline, compareText, COMPUTE_BUDGET_MS } from './diff';
import { errorMessage } from './files';
import { formatJson } from './json';
import type { WorkerRequest, WorkerResponse } from './types';

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  const deadline = performance.now() + COMPUTE_BUDGET_MS;
  let response: WorkerResponse;
  try {
    let left = request.left;
    let right = request.right;
    if (request.kind === 'json') {
      try { left = formatJson(left, deadline); }
      catch (error) { throw new Error(`Left file: ${errorMessage(error)}`, { cause: error }); }
      try { right = formatJson(right, deadline); }
      catch (error) { throw new Error(`Right file: ${errorMessage(error)}`, { cause: error }); }
    }
    const comparison = compareText(left, right, deadline);
    checkDeadline(deadline);
    response = {
      ok: true,
      result: { comparison, formatted: request.kind === 'json' ? { left, right } : undefined },
    };
  } catch (error) {
    response = { ok: false, error: errorMessage(error) };
  }
  self.postMessage(response);
};

// Retrying a request to the dashboard that failed for a passing reason: a 5xx (often a 503 while Cloudflare or a
// deploy hiccups), 429 (rate limited) or a dropped connection. Anything else (a 4xx, a 409 meaning the clip was edited
// again) is returned as it came, for the caller to decide.

export const RETRY_WAITS = [15_000, 60_000, 180_000];

/** True for an answer worth asking again. */
export const passing = status => status >= 500 || status === 429 || status === 408;

/**
 * Calls send() until it gets an answer that isn't a passing failure, waiting `waits[i]` before retry i+1.
 * Returns the last response, or throws the last error once the waits run out. Stops at once if `signal` aborts.
 * @param {() => Promise<Response>} send
 * @param {{ waits?: number[], signal?: AbortSignal, sleep?: (ms: number, signal?: AbortSignal) => Promise<void>, onRetry?: (why: string, wait: number) => void }} [options]
 */
export async function withRetry(send, { waits = RETRY_WAITS, signal, sleep = pause, onRetry } = {}) {
  for (let attempt = 0; ; attempt++) {
    let response, failure;
    try { response = await send(); } catch (error) { if (signal?.aborted) throw error; failure = error; }
    const why = failure ? failure.message : passing(response.status) ? "HTTP " + response.status : null;
    if (!why || attempt >= waits.length) { if (failure) throw failure; return response; }
    onRetry?.(why, waits[attempt]);
    await sleep(waits[attempt], signal);
    if (signal?.aborted) throw signal.reason ?? new Error("aborted");
  }
}

function pause(ms, signal) {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

// Initiating-side retry for the repository's own MCP HTTP SDK. This does not
// affect hosted connectors that do their own HTTP/SSE discovery.
const MAX_ATTEMPTS = 3;
const MAX_ELAPSED_MS = 5000;

export function retryAfterMs(value, now) {
  const text = value?.trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) {
    return Math.min(Number.MAX_SAFE_INTEGER, Number(text) * 1000);
  }
  if (!/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(text)) return null;
  const time = Date.parse(text);
  return Number.isFinite(time) ? Math.max(0, time - now) : null;
}

function isRead(init, isReadTool) {
  if (init?.method !== 'POST' || typeof init.body !== 'string') return false;
  try {
    const msg = JSON.parse(init.body);
    if (!msg || Array.isArray(msg) || msg.jsonrpc !== '2.0' || !Object.hasOwn(msg, 'id')) return false;
    return msg.method === 'tools/list' ||
      (msg.method === 'tools/call' && typeof msg.params?.name === 'string' && isReadTool(msg.params.name));
  } catch {
    return false;
  }
}

function deadlineSignal(parent, duration) {
  // The pinned SDK supports Node 18; AbortSignal.any was not present in early 18.
  const expired = AbortSignal.timeout(duration);
  if (!parent) return expired;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([parent, expired]);
  const controller = new AbortController();
  const disconnect = () => {
    parent?.removeEventListener('abort', abort);
    expired.removeEventListener('abort', expire);
  };
  function abort() {
    disconnect();
    controller.abort(parent.reason);
  }
  function expire() {
    disconnect();
    controller.abort(expired.reason);
  }
  if (parent?.aborted) abort();
  else {
    parent?.addEventListener('abort', abort, { once: true });
    expired.addEventListener('abort', expire, { once: true });
  }
  return controller.signal;
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', aborted);
      resolve();
    }, ms);
    function aborted() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', aborted, { once: true });
  });
}

// Only a trusted host uses this internal hook; requests do not supply retry policy.
export function projectsHttpFetch(isReadTool, {
  fetcher = globalThis.fetch, clock = () => performance.now(), wall = Date.now,
  sleep = wait, random = Math.random, maxElapsed = MAX_ELAPSED_MS,
} = {}) {
  // A concurrent, different read should not ignore an already observed cooldown.
  // This state is per transport instance, never per process or across credentials.
  let pauseUntil = 0;
  const limited = () => new Response('Request rate limited; retry was not permitted within the read budget.', { status: 429 });
  return async (input, init) => {
    if (!isRead(init, isReadTool)) return fetcher(input, init);
    const stop = clock() + maxElapsed;
    const signal = deadlineSignal(init.signal, maxElapsed);
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (signal.aborted) throw signal.reason;
      while (pauseUntil > clock()) {
        const delay = Math.ceil(pauseUntil - clock());
        if (delay >= stop - clock()) return limited();
        await sleep(delay, signal);
        if (clock() >= stop) return limited();
      }
      const response = await fetcher(input, { ...init, signal });
      if (response.status !== 429) return response;
      const delayHeader = response.headers.get('retry-after');
      // No untrusted 429 body or session header crosses into the SDK. A stalled
      // body must not consume the retry budget or authorize a new session.
      void response.body?.cancel().catch(() => {});
      const delay = Math.max(1, retryAfterMs(delayHeader, wall()) ?? Math.ceil(100 * (2 ** attempt) * (0.5 + random() / 2)));
      pauseUntil = Math.max(pauseUntil, clock() + delay);
      if (attempt === MAX_ATTEMPTS - 1) return limited();
    }
    throw new Error('Unreachable read retry state');
  };
}

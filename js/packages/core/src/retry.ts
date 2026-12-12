export interface RetryOptions {
  /** Tries at most this many times. Default 3. */
  maxAttempts?: number;
  /** The first wait, in ms. Default 500. */
  initialDelayMs?: number;
  /** Each wait is the previous one times this. Default 2. */
  backoffFactor?: number;
  /** Waits never exceed this, in ms. Default 30000. */
  maxDelayMs?: number;
  /** Randomizes each wait between half and all of it, so many clients don't retry in step. Default false. */
  jitter?: boolean;
  /** Which errors are worth retrying. Default: all but aborts. */
  retryIf?: (error: unknown, attempt: number) => boolean;
  /** Stops retrying (and waiting) when aborted. */
  signal?: AbortSignal;
}

/**
 * Runs `task`, retrying on failure with exponential backoff. The last error
 * is rethrown when attempts run out or `retryIf` says no.
 *
 * `this.executeF((signal) => withRetry((s) => api.load(s), { signal }), { into: 'itemsF' })`
 */
export async function withRetry<T>(task: (signal: AbortSignal | undefined, attempt: number) => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const { maxAttempts = 3, initialDelayMs = 500, backoffFactor = 2, maxDelayMs = 30_000, jitter = false, retryIf, signal } = options;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) throw new RangeError('withRetry: maxAttempts must be an integer of at least 1');
  let delay = Math.max(0, initialDelayMs);
  for (let attempt = 1; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await task(signal, attempt);
    } catch (error) {
      const aborted = signal?.aborted || (typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError');
      if (aborted || attempt >= maxAttempts || !(retryIf?.(error, attempt) ?? true)) throw error;
      await sleep(jitter ? delay * (0.5 + Math.random() * 0.5) : delay, signal);
      delay = Math.min(delay * backoffFactor, maxDelayMs);
    }
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

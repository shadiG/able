import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Able,
  AbleStore,
  Fetchable,
  firstSuccess,
  PagedList,
  Progressable,
  withRetry,
  type ExecutionKey,
  type Source,
} from '../src/index.js';

afterEach(() => {
  Able.reset();
  vi.useRealTimers();
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type State = { itemsF: Fetchable<string[]>; saveP: Progressable; queryF: Fetchable<string>; visibleF: Fetchable<string[]> };

class Items extends AbleStore<State> {
  constructor() {
    super({ itemsF: Fetchable.idle(), saveP: Progressable.idle(), queryF: Fetchable.success(''), visibleF: Fetchable.idle() });
  }
  load(task: (signal: AbortSignal) => Promise<string[]>, opts: { keepData?: boolean; key?: ExecutionKey; expected?: boolean; debounceMs?: number } = {}) {
    return this.executeF(task, {
      into: 'itemsF',
      ...(opts.keepData ? { keepData: true } : {}),
      ...(opts.key ? { key: opts.key } : {}),
      ...(opts.debounceMs ? { debounceMs: opts.debounceMs } : {}),
      ...(opts.expected ? { isExpectedError: () => true } : {}),
    });
  }
  save(task: (signal: AbortSignal, report: (p: number) => void) => Promise<void>) {
    return this.executeP(task, { into: 'saveP' });
  }
  search(q: string) {
    this.rebuild({ queryF: Fetchable.success(q) });
  }
  startDerive() {
    return this.derive('visibleF', [this.select((s) => s.itemsF), this.select((s) => s.queryF)], ([items, q]) =>
      items.filter((i) => i.includes(q)),
    );
  }
}

describe('AbleStore', () => {
  it('writes busy then success into the field', async () => {
    const store = new Items();
    const seen: string[] = [];
    store.subscribe((s) => seen.push(s.itemsF.state));
    const run = store.load(async () => ['a']);
    expect(store.state.itemsF.busy).toBe(true);
    await run.result;
    expect(store.state.itemsF.data).toEqual(['a']);
    expect(seen).toEqual(['busy', 'success']);
  });

  it('keeps data while reloading when asked', async () => {
    const store = new Items();
    await store.load(async () => ['a']).result;
    const d = deferred<string[]>();
    store.load(() => d.promise, { keepData: true });
    expect(store.state.itemsF.refreshing).toBe(true);
    expect(store.state.itemsF.latestData).toEqual(['a']);
    d.reject(new Error('offline'));
    await Promise.resolve();
    await new Promise((r) => setTimeout(r));
    expect(store.state.itemsF.hasError).toBe(true);
    expect(store.state.itemsF.latestData).toEqual(['a']);
  });

  it('cancels the previous execution with the same key and aborts its signal', async () => {
    const store = new Items();
    const first = deferred<string[]>();
    let firstSignal: AbortSignal | undefined;
    store.load((s) => ((firstSignal = s), first.promise), { key: 'load' });
    const second = store.load(async () => ['second'], { key: 'load' });
    expect(firstSignal?.aborted).toBe(true);
    await second.result;
    first.resolve(['first']);
    await new Promise((r) => setTimeout(r));
    expect(store.state.itemsF.data).toEqual(['second']);
  });

  it('debounces executions with the same key', async () => {
    vi.useFakeTimers();
    const store = new Items();
    const task = vi.fn(async () => ['x']);
    store.load(task, { key: 'search', debounceMs: 300 });
    store.load(task, { key: 'search', debounceMs: 300 });
    expect(store.isExecuting('search')).toBe(true);
    const last = store.load(task, { key: 'search', debounceMs: 300 });
    await vi.advanceTimersByTimeAsync(300);
    await last.result;
    expect(task).toHaveBeenCalledTimes(1);
    expect(store.isExecuting('search')).toBe(false);
  });

  it('reports unexpected errors globally and expected ones only in state', async () => {
    const handler = vi.fn();
    const onError = vi.fn();
    Able.configure({ onUnexpectedError: handler, observer: { onError } });
    const store = new Items();
    await store.load(async () => Promise.reject(new Error('unexpected'))).result;
    await store.load(async () => Promise.reject(new Error('expected')), { expected: true }).result;
    expect(handler).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(2);
    expect(onError.mock.calls[1]?.[2]).toEqual({ type: 'fetchable', expected: true });
    expect(store.state.itemsF.hasError).toBe(true);
  });

  it('survives a handler that throws', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    Able.onUnexpectedError(() => {
      throw new Error('bad handler');
    });
    const second = vi.fn();
    Able.onUnexpectedError(second);
    const store = new Items();
    await store.load(async () => Promise.reject(new Error('x'))).result;
    expect(second).toHaveBeenCalled();
    log.mockRestore();
  });

  it('does not report an error to the console twice when nobody handles it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await new Items().load(async () => Promise.reject(new Error('x'))).result;
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it('reports progress', async () => {
    const store = new Items();
    const seen: (number | null)[] = [];
    store.subscribe((s) => seen.push(s.saveP.progress));
    await store.save(async (_signal, report) => {
      report(0.5);
    }).result;
    expect(seen).toEqual([null, 0.5, null]);
    expect(store.state.saveP.success).toBe(true);
  });

  it('stops everything on dispose', async () => {
    const store = new Items();
    const d = deferred<string[]>();
    let signal: AbortSignal | undefined;
    store.load((s) => ((signal = s), d.promise));
    store.dispose();
    expect(signal?.aborted).toBe(true);
    d.resolve(['late']);
    await new Promise((r) => setTimeout(r));
    expect(store.state.itemsF.busy).toBe(true);
  });

  it('skips listeners when nothing changed', () => {
    const store = new Items();
    const listener = vi.fn();
    store.subscribe(listener);
    store.search('');
    expect(listener).not.toHaveBeenCalled();
  });

  it('derives a field and recomputes on change', async () => {
    const store = new Items();
    store.startDerive();
    await store.load(async () => ['apple', 'banana']).result;
    await new Promise((r) => setTimeout(r));
    expect(store.state.visibleF.data).toEqual(['apple', 'banana']);
    store.search('ban');
    await new Promise((r) => setTimeout(r));
    expect(store.state.visibleF.data).toEqual(['banana']);
  });

  it('select emits the current value, then only changes', () => {
    const store = new Items();
    const seen: string[] = [];
    const source: Source<Fetchable<string>> = store.select((s) => s.queryF);
    source.subscribe({ next: (f) => seen.push(f.data) });
    store.search('a');
    store.search('a');
    store.load(async () => []);
    expect(seen).toEqual(['', 'a']);
  });

  it('firstSuccess resolves with the first success', async () => {
    const store = new Items();
    const p = firstSuccess(store.select((s) => s.itemsF));
    await store.load(async () => ['z']).result;
    await expect(p).resolves.toEqual(['z']);
  });
});

type PageState = { countriesF: Fetchable<PagedList<number>> };
class Pages extends AbleStore<PageState> {
  constructor(private fetch: (key: unknown) => Promise<{ items: number[]; nextPageKey?: number }>) {
    super({ countriesF: Fetchable.idle() });
  }
  more(refresh = false) {
    return this.executeNextPage({ into: 'countriesF', fetch: (k) => this.fetch(k), firstPageKey: 0, refresh });
  }
}

describe('paging', () => {
  it('appends pages and stops at the last one', async () => {
    const store = new Pages(async (k) => (k === 0 ? { items: [1, 2], nextPageKey: 1 } : { items: [3] }));
    await store.more()?.result;
    expect(store.state.countriesF.data.items).toEqual([1, 2]);
    const loading = store.more();
    expect(store.state.countriesF.refreshing).toBe(true);
    expect(store.more()).toBeUndefined();
    await loading?.result;
    expect(store.state.countriesF.data.items).toEqual([1, 2, 3]);
    expect(store.state.countriesF.data.hasMore).toBe(false);
    expect(store.more()).toBeUndefined();
    await store.more(true)?.result;
    expect(store.state.countriesF.data.items).toEqual([1, 2]);
  });
});

describe('withRetry', () => {
  it('retries then succeeds', async () => {
    let n = 0;
    const result = await withRetry(async () => {
      if (++n < 3) throw new Error('flaky');
      return n;
    }, { initialDelayMs: 1 });
    expect(result).toBe(3);
  });

  it('stops when retryIf says no and when aborted', async () => {
    await expect(withRetry(async () => Promise.reject(new Error('fatal')), { retryIf: () => false })).rejects.toThrow('fatal');
    const c = new AbortController();
    const p = withRetry(async () => Promise.reject(new Error('x')), { initialDelayMs: 10_000, signal: c.signal });
    c.abort();
    await expect(p).rejects.toBeDefined();
  });
});

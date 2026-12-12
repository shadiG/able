import { combineF, combineP, type CombinedData } from './combine.js';
import { defaultEquals, type Equals } from './equality.js';
import { Fetchable } from './fetchable.js';
import { Progressable } from './progressable.js';

export type Unsubscribe = () => void;

export interface Observer<T> {
  next(value: T): void;
  error?(error: unknown): void;
  complete?(): void;
}

/**
 * A minimal push source, the TypeScript stand-in for Dart's `Stream`.
 * Subscribing starts it; the returned function stops it. Errors and
 * completion are terminal. Anything with this `subscribe` shape works,
 * including an RxJS Observable.
 */
export interface Source<T> {
  subscribe(observer: Observer<T>): Unsubscribe | { unsubscribe(): void };
}

/** Builds a {@link Source}. The producer runs once per subscriber. */
export function createSource<T>(producer: (observer: Required<Observer<T>>) => Unsubscribe | void): Source<T> {
  return {
    subscribe(observer) {
      let closed = false;
      let cleanup: Unsubscribe | void;
      const stop = (): void => {
        if (closed) return;
        closed = true;
        if (cleanup) cleanup();
      };
      const safe: Required<Observer<T>> = {
        next: (v) => {
          if (!closed) observer.next(v);
        },
        error: (e) => {
          if (closed) return;
          stop();
          observer.error?.(e);
        },
        complete: () => {
          if (closed) return;
          stop();
          observer.complete?.();
        },
      };
      cleanup = producer(safe);
      if (closed && cleanup) cleanup();
      return stop;
    },
  };
}

/** Subscribes and always returns a plain unsubscribe function. */
export function subscribeTo<T>(source: Source<T>, observer: Observer<T>): Unsubscribe {
  const sub = source.subscribe(observer);
  return typeof sub === 'function' ? sub : () => sub.unsubscribe();
}

/** An error that stands for "cancelled by Able", never reported. */
export function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted && error === signal.reason) return true;
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
}

/**
 * A Promise-returning task as a Fetchable source: busy, then success. A
 * rejection is a source error (it becomes `Fetchable.error` where it is
 * presented). Unsubscribing aborts `signal`.
 */
export function futureAsFetchable<T>(task: (signal: AbortSignal) => Promise<T> | T): Source<Fetchable<T>> {
  return createSource((o) => {
    const controller = new AbortController();
    o.next(Fetchable.busy<T>());
    runTask(task, controller.signal).then(
      (data) => {
        o.next(Fetchable.success(data));
        o.complete();
      },
      (e: unknown) => {
        if (!controller.signal.aborted) o.error(e);
      },
    );
    return () => controller.abort();
  });
}

/**
 * An action as a Progressable source: busy, then success. `report` sets the
 * busy progress (0 to 1) while it runs.
 */
export function futureAsProgressable(
  task: (signal: AbortSignal, report: (progress: number) => void) => Promise<unknown> | unknown,
): Source<Progressable> {
  return createSource((o) => {
    const controller = new AbortController();
    let done = false;
    o.next(Progressable.busy());
    const report = (p: number): void => {
      if (!done && !controller.signal.aborted) o.next(Progressable.busy(p));
    };
    runTask((signal) => task(signal, report), controller.signal).then(
      () => {
        done = true;
        o.next(Progressable.success());
        o.complete();
      },
      (e: unknown) => {
        done = true;
        if (!controller.signal.aborted) o.error(e);
      },
    );
    return () => controller.abort();
  });
}

/** An async iterable as a Fetchable source: busy, then one success per item. */
export function streamAsFetchable<T>(iterable: (signal: AbortSignal) => AsyncIterable<T>): Source<Fetchable<T>> {
  return createSource((o) => {
    const controller = new AbortController();
    o.next(Fetchable.busy<T>());
    void (async () => {
      try {
        for await (const item of iterable(controller.signal)) {
          if (controller.signal.aborted) return;
          o.next(Fetchable.success(item));
        }
        o.complete();
      } catch (e) {
        if (!controller.signal.aborted) o.error(e);
      }
    })();
    return () => controller.abort();
  });
}

async function runTask<T>(task: (signal: AbortSignal) => Promise<T> | T, signal: AbortSignal): Promise<T> {
  return task(signal);
}

/** A source of one value that completes at once. */
export function just<T>(value: T): Source<T> {
  return createSource((o) => {
    o.next(value);
    o.complete();
  });
}

/** Drops values equal to the previous one. */
export function distinct<T>(source: Source<T>, equals: Equals<T> = defaultEquals): Source<T> {
  return createSource((o) => {
    let has = false;
    let last: T;
    return subscribeTo(source, {
      next: (v) => {
        if (has && equals(last, v)) return;
        has = true;
        last = v;
        o.next(v);
      },
      error: o.error,
      complete: o.complete,
    });
  });
}

/** Maps every value. */
export function mapSource<T, R>(source: Source<T>, mapper: (value: T) => R): Source<R> {
  return createSource((o) =>
    subscribeTo(source, { next: (v) => o.next(mapper(v)), error: o.error, complete: o.complete }),
  );
}

/**
 * Stops after the first success, emitting it (Dart's `takeOnceSuccess`).
 * Also stops after an error value.
 */
export function takeUntilSettled<T extends Fetchable<unknown> | Progressable>(source: Source<T>): Source<T> {
  return createSource((o) =>
    subscribeTo(source, {
      next: (v) => {
        o.next(v);
        if (v.success) o.complete();
      },
      error: o.error,
      complete: o.complete,
    }),
  );
}

function combineLatest<T>(sources: readonly Source<T>[]): Source<T[]> {
  return createSource((o) => {
    if (sources.length === 0) {
      o.next([]);
      o.complete();
      return;
    }
    const values: T[] = new Array<T>(sources.length);
    const has: boolean[] = sources.map(() => false);
    let ready = 0;
    let completed = 0;
    const subs: Unsubscribe[] = [];
    sources.forEach((s, i) => {
      subs.push(
        subscribeTo(s, {
          next: (v) => {
            if (!has[i]) {
              has[i] = true;
              ready++;
            }
            values[i] = v;
            if (ready === sources.length) o.next(values.slice());
          },
          error: o.error,
          complete: () => {
            if (++completed === sources.length) o.complete();
          },
        }),
      );
    });
    return () => subs.forEach((u) => u());
  });
}

/** The latest value of every Fetchable source, combined with {@link combineF}. */
export function combineFSources<const T extends readonly Fetchable<unknown>[]>(
  ...sources: { [K in keyof T]: Source<T[K]> }
): Source<Fetchable<CombinedData<T>>> {
  return mapSource(combineLatest(sources as readonly Source<Fetchable<unknown>>[]), (values) => combineF(...values) as Fetchable<CombinedData<T>>);
}

/** The latest value of every Progressable source, combined with {@link combineP}. */
export function combinePSources(...sources: readonly Source<Progressable>[]): Source<Progressable> {
  return mapSource(combineLatest(sources), (values) => combineP(...values));
}

/**
 * Maps each success to `mapper`'s source; other states pass through. A new
 * upstream value cancels the previous inner source, so a slow result for an
 * old input never overwrites a newer one.
 */
export function switchMapOnSuccessF<T, R>(
  source: Source<Fetchable<T>>,
  mapper: (data: T) => Source<Fetchable<R>>,
): Source<Fetchable<R>> {
  return createSource((o) => {
    let inner: Unsubscribe | undefined;
    let outerDone = false;
    let innerDone = true;
    const outer = subscribeTo(source, {
      next: (f) => {
        inner?.();
        inner = undefined;
        if (!f.success) {
          innerDone = true;
          o.next(f.mapSuccess(() => undefined as R));
          return;
        }
        innerDone = false;
        inner = subscribeTo(mapper(f.data), {
          next: o.next,
          error: o.error,
          complete: () => {
            innerDone = true;
            if (outerDone) o.complete();
          },
        });
      },
      error: o.error,
      complete: () => {
        outerDone = true;
        if (innerDone) o.complete();
      },
    });
    return () => {
      outer();
      inner?.();
    };
  });
}

/**
 * Resolves with the first success's data and rejects with the first error
 * (a source error or an error value). Dart's `asFuture`.
 */
export function firstSuccess<T>(source: Source<Fetchable<T>>, signal?: AbortSignal): Promise<T> {
  return firstSettled(source, signal).then((f) => f.data);
}

/** Resolves when the first success comes, rejects on the first error. */
export function firstSuccessP(source: Source<Progressable>, signal?: AbortSignal): Promise<void> {
  return firstSettled(source, signal).then(() => undefined);
}

function firstSettled<V extends Fetchable<unknown> | Progressable>(source: Source<V>, signal?: AbortSignal): Promise<V> {
  return new Promise<V>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    let unsubscribe: Unsubscribe | undefined;
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      fn();
      unsubscribe?.();
    };
    const onAbort = (): void => finish(() => reject(signal?.reason));
    signal?.addEventListener('abort', onAbort, { once: true });
    unsubscribe = subscribeTo(source, {
      next: (v) => {
        if (v.success) finish(() => resolve(v));
        else if (v.hasError) finish(() => reject(v.error));
      },
      error: (e) => finish(() => reject(e)),
      complete: () => finish(() => reject(new Error('Source completed without a success'))),
    });
    if (settled) unsubscribe();
  });
}

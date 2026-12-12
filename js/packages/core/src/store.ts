import { notifyObserver, reportUnexpectedError, type AbleType } from './config.js';
import { defaultEquals } from './equality.js';
import { Fetchable } from './fetchable.js';
import { PagedList, type PageResult } from './paging.js';
import { Progressable } from './progressable.js';
import {
  combineFSources,
  createSource,
  distinct,
  futureAsFetchable,
  futureAsProgressable,
  isAbortError,
  subscribeTo,
  switchMapOnSuccessF,
  takeUntilSettled,
  type Source,
  type Unsubscribe,
} from './source.js';
import { validateAbleState, type AbleStateShape } from './validate.js';

/** Identifies an execution, so starting another with the same key cancels it. */
export type ExecutionKey = string | symbol;

/** The keys of `S` that hold a Fetchable. */
export type FetchableKeys<S> = { [K in keyof S]: S[K] extends Fetchable<any> ? K : never }[keyof S];

/** The keys of `S` that hold a Progressable. */
export type ProgressableKeys<S> = { [K in keyof S]: S[K] extends Progressable ? K : never }[keyof S];

/** The data type of a Fetchable field: `FieldData<Fetchable<User>>` is `User`. */
export type FieldData<F> = F extends Fetchable<infer D> ? D : never;

/** The keys of `S` that hold a `Fetchable<PagedList<...>>`. */
export type PagedKeys<S> = { [K in keyof S]: S[K] extends Fetchable<PagedList<any>> ? K : never }[keyof S];

type PageItem<F> = F extends Fetchable<PagedList<infer T>> ? T : never;

interface CommonOptions {
  /** Starting an execution with a key cancels the running one with the same key. */
  key?: ExecutionKey;
  /** Waits this long before starting; a new call with the same `key` restarts the wait. */
  debounceMs?: number;
  /** Errors this returns true for are expected: shown in state, not reported globally. */
  isExpectedError?: (error: unknown) => boolean;
  /** Called for an unexpected error, before the global handlers. */
  onUnexpectedError?: (error: unknown) => void;
  /** `true` (default) stops at the first success; `false` keeps listening (a live mirror). */
  takeOnce?: boolean;
}

/** Options that write the result into a Fetchable field of the state. */
export interface ExecuteIntoFOptions<S, K extends keyof S> extends CommonOptions {
  /** The state field the result is written to. */
  into: K;
  /** Keep the field's current data on screen while busy or on error (ADR-007). */
  keepData?: boolean;
  /** Also called with every value, after the field was written. */
  then?: (value: Fetchable<FieldData<S[K]>>) => void;
}

/** Options that hand every value to a callback. */
export interface ExecuteThenFOptions<T> extends CommonOptions {
  then: (value: Fetchable<T>) => void;
}

export interface ExecutePOptions<S> extends CommonOptions {
  /** The Progressable field the state is written to. */
  into?: ProgressableKeys<S>;
  then?: (value: Progressable) => void;
}

/** A running execution. */
export interface Execution<V> {
  /** Stops it. Its `then`/`into` get no further values. */
  cancel(): void;
  /** Resolves with the last value once it ends (finished, failed or cancelled). Never rejects. */
  readonly result: Promise<V | undefined>;
}

export interface NextPageOptions<S, K extends keyof S> {
  /** The `Fetchable<PagedList<T>>` field. */
  into: K;
  fetch: (pageKey: unknown, signal: AbortSignal) => Promise<PageResult<PageItem<S[K]>>>;
  /** Start again from `firstPageKey`, keeping the old items until the first page arrives. */
  refresh?: boolean;
  firstPageKey?: unknown;
  key?: ExecutionKey;
  isExpectedError?: (error: unknown) => boolean;
}

type Patch<S> = Partial<S> | ((state: S) => Partial<S>);

/**
 * The base class for Able stores, the counterpart of Dart's `AbleCubit`.
 *
 * Its state is a plain object whose fields are all Fetchables (named `...F`)
 * or Progressables (named `...P`), checked by the type system and again at
 * runtime. The state only changes through {@link rebuild} and the
 * `execute*` methods, which are protected: components read state and call
 * the store's public methods, never write state themselves.
 *
 * ```ts
 * type TodosState = { todosF: Fetchable<Todo[]>; addP: Progressable };
 *
 * class TodosStore extends AbleStore<TodosState> {
 *   constructor(private api: Api) {
 *     super({ todosF: Fetchable.idle(), addP: Progressable.idle() });
 *   }
 *   load() {
 *     return this.executeF((signal) => this.api.todos(signal), { into: 'todosF', keepData: true, key: 'load' });
 *   }
 *   add(title: string) {
 *     return this.executeP(() => this.api.add(title), { into: 'addP', then: (p) => p.success && this.load() });
 *   }
 * }
 * ```
 */
export abstract class AbleStore<S extends AbleStateShape<S>> {
  #state: S;
  readonly #keys: ReadonlySet<string>;
  readonly #listeners = new Set<(state: S, previous: S) => void>();
  readonly #running = new Set<Unsubscribe>();
  readonly #keyed = new Map<ExecutionKey, Unsubscribe>();
  #disposed = false;

  protected constructor(initialState: S) {
    validateAbleState(initialState, this.constructor.name);
    this.#keys = new Set(Object.keys(initialState));
    this.#state = Object.freeze({ ...initialState });
  }

  /** The current state. Frozen: change it with {@link rebuild}. */
  get state(): S {
    return this.#state;
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  /**
   * Calls `listener` after every state change. Returns a function that
   * removes it. Compatible with React's `useSyncExternalStore`.
   */
  subscribe(listener: (state: S, previous: S) => void): Unsubscribe {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * One field (or any value computed from the state) as a {@link Source}:
   * the current value first, then every change. Unchanged values are
   * dropped, so a mirror does not rebuild for unrelated changes (the Dart
   * `.distinct()` rule is built in).
   */
  select<T>(selector: (state: S) => T): Source<T> {
    return distinct(
      createSource<T>((o) => {
        o.next(selector(this.#state));
        if (this.#disposed) {
          o.complete();
          return;
        }
        return this.subscribe((s) => o.next(selector(s)));
      }),
    );
  }

  /**
   * Replaces some fields. Unchanged fields keep their identity; when nothing
   * changed no listener is called. Ignored once the store is disposed.
   */
  protected rebuild(patch: Patch<S>): void {
    if (this.#disposed) return;
    const previous = this.#state;
    const changes = typeof patch === 'function' ? patch(previous) : patch;
    validateAbleState(changes, this.constructor.name, this.#keys);
    let changed = false;
    const next = { ...previous } as Record<string, unknown>;
    for (const key of Object.keys(changes)) {
      if (!this.#keys.has(key)) continue;
      const value = (changes as Record<string, unknown>)[key];
      if (!defaultEquals(previous[key as keyof S], value)) {
        next[key] = value;
        changed = true;
      }
    }
    if (!changed) return;
    this.#state = Object.freeze(next) as S;
    notifyObserver((o) => o.onRebuild?.(this, previous, this.#state));
    for (const listener of [...this.#listeners]) {
      try {
        listener(this.#state, previous);
      } catch (e) {
        reportUnexpectedError(e, { store: this, type: 'fetchable' });
      }
    }
  }

  /**
   * Runs a task and presents it as a Fetchable: busy, then success or error.
   * Pass `into` to write it to a field, or `then` to handle every value.
   */
  protected executeF<K extends FetchableKeys<S>>(
    task: (signal: AbortSignal) => Promise<FieldData<S[K]>> | FieldData<S[K]>,
    options: ExecuteIntoFOptions<S, K>,
  ): Execution<Fetchable<FieldData<S[K]>>>;
  protected executeF<T>(task: (signal: AbortSignal) => Promise<T> | T, options: ExecuteThenFOptions<T>): Execution<Fetchable<T>>;
  protected executeF(
    task: (signal: AbortSignal) => unknown,
    options: ExecuteIntoFOptions<S, FetchableKeys<S>> | ExecuteThenFOptions<unknown>,
  ): Execution<Fetchable<unknown>> {
    return this.#presentF(futureAsFetchable(task), options);
  }

  /** Presents a Fetchable source: another store's field, a stream. */
  protected executeSF<K extends FetchableKeys<S>>(
    source: Source<Fetchable<FieldData<S[K]>>>,
    options: ExecuteIntoFOptions<S, K>,
  ): Execution<Fetchable<FieldData<S[K]>>>;
  protected executeSF<T>(source: Source<Fetchable<T>>, options: ExecuteThenFOptions<T>): Execution<Fetchable<T>>;
  protected executeSF(
    source: Source<Fetchable<unknown>>,
    options: ExecuteIntoFOptions<S, FetchableKeys<S>> | ExecuteThenFOptions<unknown>,
  ): Execution<Fetchable<unknown>> {
    return this.#presentF(source, options);
  }

  #presentF(
    source: Source<Fetchable<unknown>>,
    options: ExecuteIntoFOptions<S, FetchableKeys<S>> | ExecuteThenFOptions<unknown>,
  ): Execution<Fetchable<unknown>> {
    const into = 'into' in options ? options.into : undefined;
    const keepData = 'keepData' in options ? options.keepData : false;
    const then = options.then as ((value: Fetchable<unknown>) => void) | undefined;
    return this.#present(source, 'fetchable', options, (e) => Fetchable.error<unknown>(e), (value) => {
      if (into !== undefined) {
        const current = this.#state[into] as Fetchable<unknown>;
        const next = keepData ? value.keepingDataOf(current) : value;
        this.rebuild({ [into]: next } as unknown as Partial<S>);
      }
      then?.(value);
    });
  }

  /** Runs an action and presents it as a Progressable. `report` sets the busy progress. */
  protected executeP(
    task: (signal: AbortSignal, report: (progress: number) => void) => Promise<unknown> | unknown,
    options: ExecutePOptions<S>,
  ): Execution<Progressable> {
    return this.executeSP(futureAsProgressable(task), options);
  }

  /** Presents a Progressable source. */
  protected executeSP(source: Source<Progressable>, options: ExecutePOptions<S>): Execution<Progressable> {
    const { into, then } = options;
    return this.#present(source, 'progressable', options, (e) => Progressable.error(e), (value) => {
      if (into !== undefined) this.rebuild({ [into]: value } as unknown as Partial<S>);
      then?.(value);
    });
  }

  /** Keeps a field in sync with a source for the store's lifetime (`takeOnce: false`). */
  protected mirror<K extends FetchableKeys<S>>(
    source: Source<Fetchable<FieldData<S[K]>>>,
    into: K,
    options: { keepData?: boolean } = {},
  ): Execution<Fetchable<FieldData<S[K]>>> {
    return this.executeSF<K>(source, { into, takeOnce: false, ...(options.keepData ? { keepData: true } : {}) });
  }

  /**
   * Derives a field from other Fetchable sources. Whenever all of them are
   * successes, `compute` runs with their data; a newer input cancels a
   * computation still running. Busy and error inputs pass through. Keeps the
   * field's data while recomputing unless `keepData` is false.
   *
   * ```ts
   * this.derive('visibleF', [this.select((s) => s.itemsF), this.select((s) => s.queryF)],
   *   ([items, query]) => items.filter((i) => i.name.includes(query)));
   * ```
   */
  protected derive<K extends FetchableKeys<S>, const I extends readonly Fetchable<unknown>[]>(
    into: K,
    sources: { [J in keyof I]: Source<I[J]> },
    compute: (data: { -readonly [J in keyof I]: FieldData<I[J]> }, signal: AbortSignal) => Promise<FieldData<S[K]>> | FieldData<S[K]>,
    options: { keepData?: boolean; key?: ExecutionKey } = {},
  ): Execution<Fetchable<FieldData<S[K]>>> {
    const combined = distinct(combineFSources<I>(...sources));
    return this.executeSF<K>(
      switchMapOnSuccessF(combined, (data) => futureAsFetchable((signal) => compute(data, signal))),
      { into, takeOnce: false, keepData: options.keepData ?? true, ...(options.key !== undefined ? { key: options.key } : {}) },
    );
  }

  /**
   * Loads the next page of a `Fetchable<PagedList<T>>` field. The loaded
   * items stay while the next page loads or fails. Returns undefined (doing
   * nothing) when there is no next page, or a page is already loading and
   * this is not a refresh.
   */
  protected executeNextPage<K extends PagedKeys<S>>(options: NextPageOptions<S, K>): Execution<Fetchable<FieldData<S[K]>>> | undefined {
    type T = PageItem<S[K]>;
    const current = this.#state[options.into] as Fetchable<PagedList<T>>;
    const { refresh = false } = options;
    if (!refresh && current.busy) return undefined;
    const base = refresh || !current.hasLatestData ? PagedList.empty<T>(options.firstPageKey) : current.latestData;
    if (!base.hasMore) return undefined;
    const run = this.#presentF(
      futureAsFetchable(async (signal) => base.append(await options.fetch(base.nextPageKey, signal))),
      {
        into: options.into as unknown as FetchableKeys<S>,
        keepData: true,
        key: options.key ?? `able.page.${String(options.into)}`,
        ...(options.isExpectedError ? { isExpectedError: options.isExpectedError } : {}),
      },
    );
    return run as Execution<Fetchable<FieldData<S[K]>>>;
  }

  /** Whether an execution started with `key` is still running (or waiting out its debounce). */
  isExecuting(key: ExecutionKey): boolean {
    return this.#keyed.has(key);
  }

  /** Cancels the running execution started with `key`, if any. */
  cancelExecution(key: ExecutionKey): void {
    const cancel = this.#keyed.get(key);
    if (cancel) cancel();
  }

  /** Cancels every execution and drops every listener. The state stays readable but no longer changes. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const cancel of [...this.#running]) cancel();
    this.#running.clear();
    this.#keyed.clear();
    this.#listeners.clear();
    this.onDispose();
  }

  /** Override to release resources of your own. */
  protected onDispose(): void {}

  #present<V extends Fetchable<unknown> | Progressable>(
    source: Source<V>,
    type: AbleType,
    options: CommonOptions,
    toError: (error: unknown) => V,
    deliver: (value: V) => void,
  ): Execution<V> {
    let resolve!: (value: V | undefined) => void;
    const result = new Promise<V | undefined>((r) => (resolve = r));
    let last: V | undefined;
    let ended = false;
    let unsubscribe: Unsubscribe | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const { key, takeOnce = true, debounceMs } = options;

    const end = (): void => {
      if (ended) return;
      ended = true;
      if (timer !== undefined) clearTimeout(timer);
      unsubscribe?.();
      this.#running.delete(cancel);
      if (key !== undefined && this.#keyed.get(key) === cancel) this.#keyed.delete(key);
      resolve(last);
    };
    const cancel = (): void => end();

    if (this.#disposed) {
      end();
      return { cancel, result };
    }
    if (key !== undefined) this.cancelExecution(key);
    this.#running.add(cancel);
    if (key !== undefined) this.#keyed.set(key, cancel);

    const emit = (value: V): void => {
      if (ended) return;
      last = value;
      try {
        deliver(value);
      } catch (e) {
        reportUnexpectedError(e, { store: this, type });
      }
    };

    const start = (): void => {
      timer = undefined;
      if (ended) return;
      const watched = takeOnce ? takeUntilSettled(source) : source;
      unsubscribe = subscribeTo(watched, {
        next: emit,
        error: (error) => {
          if (ended || isAbortError(error)) return end();
          const expected = options.isExpectedError?.(error) ?? false;
          emit(toError(error));
          notifyObserver((o) => o.onError?.(this, error, { type, expected }));
          if (!expected) {
            try {
              options.onUnexpectedError?.(error);
            } catch (e) {
              console.error('[able] onUnexpectedError threw', e);
            }
            reportUnexpectedError(error, { store: this, type });
          }
          end();
        },
        complete: end,
      });
      if (ended) unsubscribe();
    };

    if (debounceMs !== undefined && debounceMs > 0) timer = setTimeout(start, debounceMs);
    else start();
    return { cancel, result };
  }
}

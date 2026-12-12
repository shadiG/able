import { defaultEquals, type Equals } from './equality.js';
import { Progressable } from './progressable.js';
import { AbleState } from './state.js';

const NOTHING: unique symbol = Symbol('able.nothing');
type Kept<D> = D | typeof NOTHING;

/**
 * Async state of a value that has a result: idle, busy, success (with data)
 * or error. Immutable; every change returns a new value.
 *
 * Busy and error values can keep the data of an earlier success
 * ({@link toRefreshing}, {@link keepingDataOf}), so a reload keeps the old
 * data on screen (ADR-007). `data` still only works on success.
 */
export class Fetchable<D> {
  readonly #state: AbleState;
  readonly #data: Kept<D>;
  readonly #error: unknown;

  private constructor(state: AbleState, data: Kept<D>, error: unknown) {
    this.#state = state;
    this.#data = data;
    this.#error = error;
    Object.freeze(this);
  }

  static idle<D = never>(): Fetchable<D> {
    return new Fetchable<D>(AbleState.idle, NOTHING, undefined);
  }

  static busy<D = never>(): Fetchable<D> {
    return new Fetchable<D>(AbleState.busy, NOTHING, undefined);
  }

  static success<D>(data: D): Fetchable<D> {
    return new Fetchable<D>(AbleState.success, data, undefined);
  }

  /** An error. `error` may be anything, `undefined` and `null` included. */
  static error<D = never>(error: unknown): Fetchable<D> {
    return new Fetchable<D>(AbleState.error, NOTHING, error);
  }

  /** Whether `value` is a Fetchable (from any copy of this library). */
  static is(value: unknown): value is Fetchable<unknown> {
    return value instanceof Fetchable;
  }

  get state(): AbleState {
    return this.#state;
  }

  get idle(): boolean {
    return this.#state === AbleState.idle;
  }

  get busy(): boolean {
    return this.#state === AbleState.busy;
  }

  get success(): boolean {
    return this.#state === AbleState.success;
  }

  get hasError(): boolean {
    return this.#state === AbleState.error;
  }

  get idleOrBusy(): boolean {
    return this.idle || this.busy;
  }

  /** The success data. Throws unless this is a success. */
  get data(): D {
    if (this.#state !== AbleState.success) {
      throw new Error(`Fetchable(${this.#state}): data is only available on success`);
    }
    return this.#data as D;
  }

  /** The success data, or `null` in any other state. */
  get dataOrNull(): D | null {
    return this.#state === AbleState.success ? (this.#data as D) : null;
  }

  /** The error when this is an error, `undefined` otherwise. Check {@link hasError}, not this. */
  get error(): unknown {
    return this.#state === AbleState.error ? this.#error : undefined;
  }

  /** Whether {@link latestData} is available: a success, or a busy/error value that kept data. */
  get hasLatestData(): boolean {
    return this.#data !== NOTHING;
  }

  /** The success data, or the data a busy/error value kept. Throws when there is none. */
  get latestData(): D {
    if (this.#data === NOTHING) throw new Error(`${this.toString()} has no latest data`);
    return this.#data;
  }

  get latestDataOrNull(): D | null {
    return this.#data === NOTHING ? null : this.#data;
  }

  /** Busy while still holding earlier data: a reload, or a next page loading. */
  get refreshing(): boolean {
    return this.busy && this.hasLatestData;
  }

  toBusy(): Fetchable<D> {
    return Fetchable.busy<D>();
  }

  /** Busy, keeping this value's data (or the data it already kept). */
  toRefreshing(): Fetchable<D> {
    return new Fetchable<D>(AbleState.busy, this.#data, undefined);
  }

  /**
   * This value, carrying `previous`'s latest data when this one is busy or an
   * error and `previous` has data. Success and idle are returned as they are.
   */
  keepingDataOf(previous: Fetchable<D>): Fetchable<D> {
    if (!previous.hasLatestData) return this;
    if (this.#state === AbleState.busy || this.#state === AbleState.error) {
      return new Fetchable<D>(this.#state, previous.latestData, this.#error);
    }
    return this;
  }

  /** Calls the callback for the current state. Every state must be handled. */
  when<R>(cases: {
    idle: () => R;
    busy: () => R;
    success: (data: D) => R;
    error: (error: unknown) => R;
  }): R {
    switch (this.#state) {
      case AbleState.idle:
        return cases.idle();
      case AbleState.busy:
        return cases.busy();
      case AbleState.success:
        return cases.success(this.#data as D);
      case AbleState.error:
        return cases.error(this.#error);
    }
  }

  /** Like {@link when}, with `orElse` for the states you leave out. */
  maybeWhen<R>(cases: {
    orElse: () => R;
    idle?: () => R;
    busy?: () => R;
    success?: (data: D) => R;
    error?: (error: unknown) => R;
  }): R {
    return this.when({
      idle: cases.idle ?? cases.orElse,
      busy: cases.busy ?? cases.orElse,
      success: cases.success ?? (() => cases.orElse()),
      error: cases.error ?? (() => cases.orElse()),
    });
  }

  /** Maps the success data and any kept data; other states pass through. */
  mapSuccess<R>(mapper: (data: D) => R): Fetchable<R> {
    const data: Kept<R> = this.#data === NOTHING ? NOTHING : mapper(this.#data);
    return new Fetchable<R>(this.#state, data, this.#error);
  }

  /** Drops the data: success becomes a plain success, the other states carry over. */
  asProgressable(): Progressable {
    switch (this.#state) {
      case AbleState.idle:
        return Progressable.idle();
      case AbleState.busy:
        return Progressable.busy();
      case AbleState.success:
        return Progressable.success();
      case AbleState.error:
        return Progressable.error(this.#error);
    }
  }

  /**
   * Structural equality: same state, equal data (success or kept) and the
   * same error. Data is compared with `dataEquals` (default
   * {@link defaultEquals}); errors by identity.
   */
  equals(other: unknown, dataEquals: Equals = defaultEquals): boolean {
    if (this === other) return true;
    if (!(other instanceof Fetchable)) return false;
    if (this.#state !== other.#state || !Object.is(this.#error, other.#error)) return false;
    const a = this.#data;
    const b = other.#data as unknown;
    if (a === NOTHING || b === NOTHING) return a === b;
    return dataEquals(a, b);
  }

  toString(): string {
    const kept = this.hasLatestData && !this.success ? ` (keeping ${String(this.#data)})` : '';
    switch (this.#state) {
      case AbleState.idle:
        return 'Fetchable(Idle)';
      case AbleState.busy:
        return `Fetchable(Busy)${kept}`;
      case AbleState.success:
        return `Fetchable(Success) : ${String(this.#data)}`;
      case AbleState.error:
        return `Fetchable(Error) : ${describeError(this.#error)}${kept}`;
    }
  }

  /** For logs and devtools. Errors are reduced to their name and message. */
  toJSON(): { state: AbleState; data?: D; latestData?: D; error?: string } {
    const json: { state: AbleState; data?: D; latestData?: D; error?: string } = { state: this.#state };
    if (this.success) json.data = this.#data as D;
    else if (this.hasLatestData) json.latestData = this.#data as D;
    if (this.hasError) json.error = describeError(this.#error);
    return json;
  }
}

export function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  try {
    return String(error);
  } catch {
    return '[unprintable error]';
  }
}

/** Wraps a plain value as a successful Fetchable. */
export function asFetchable<D>(value: D): Fetchable<D> {
  return Fetchable.success(value);
}

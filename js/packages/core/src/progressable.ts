import { describeError, Fetchable } from './fetchable.js';
import { AbleState } from './state.js';


/**
 * Async state of an action with no result (save, delete, sign in): idle,
 * busy (optionally with a progress from 0 to 1), success or error.
 * Immutable.
 */
export class Progressable {
  readonly #state: AbleState;
  readonly #progress: number | null;
  readonly #error: unknown;

  private constructor(state: AbleState, progress: number | null, error: unknown) {
    this.#state = state;
    this.#progress = progress;
    this.#error = error;
    Object.freeze(this);
  }

  static readonly #IDLE = new Progressable(AbleState.idle, null, undefined);
  static readonly #BUSY = new Progressable(AbleState.busy, null, undefined);
  static readonly #SUCCESS = new Progressable(AbleState.success, null, undefined);

  static idle(): Progressable {
    return Progressable.#IDLE;
  }

  static success(): Progressable {
    return Progressable.#SUCCESS;
  }

  /**
   * Busy. `progress`, from 0 to 1, is optional: set it when the work can
   * report how far along it is. Out-of-range values are clamped; NaN throws.
   */
  static busy(progress?: number | null): Progressable {
    if (progress == null) return Progressable.#BUSY;
    if (Number.isNaN(progress)) throw new RangeError('Progressable.busy: progress is NaN');
    return new Progressable(AbleState.busy, Math.min(1, Math.max(0, progress)), undefined);
  }

  static error(error: unknown): Progressable {
    return new Progressable(AbleState.error, null, error);
  }

  static is(value: unknown): value is Progressable {
    return value instanceof Progressable;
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

  get successOrIdle(): boolean {
    return this.success || this.idle;
  }

  /** How far along a busy action is, from 0 to 1; null when unknown or not busy. */
  get progress(): number | null {
    return this.#progress;
  }

  get error(): unknown {
    return this.#state === AbleState.error ? this.#error : undefined;
  }

  toBusy(): Progressable {
    return Progressable.#BUSY;
  }

  when<R>(cases: {
    idle: () => R;
    busy: (progress: number | null) => R;
    success: () => R;
    error: (error: unknown) => R;
  }): R {
    switch (this.#state) {
      case AbleState.idle:
        return cases.idle();
      case AbleState.busy:
        return cases.busy(this.#progress);
      case AbleState.success:
        return cases.success();
      case AbleState.error:
        return cases.error(this.#error);
    }
  }

  maybeWhen<R>(cases: {
    orElse: () => R;
    idle?: () => R;
    busy?: (progress: number | null) => R;
    success?: () => R;
    error?: (error: unknown) => R;
  }): R {
    return this.when({
      idle: cases.idle ?? cases.orElse,
      busy: cases.busy ?? (() => cases.orElse()),
      success: cases.success ?? cases.orElse,
      error: cases.error ?? (() => cases.orElse()),
    });
  }

  /** The same state as a Fetchable, with `data` attached on success. */
  asFetchable<D>(data: D): Fetchable<D> {
    switch (this.#state) {
      case AbleState.idle:
        return Fetchable.idle<D>();
      case AbleState.busy:
        return Fetchable.busy<D>();
      case AbleState.success:
        return Fetchable.success(data);
      case AbleState.error:
        return Fetchable.error<D>(this.#error);
    }
  }

  equals(other: unknown): boolean {
    if (this === other) return true;
    return (
      other instanceof Progressable &&
      this.#state === other.#state &&
      this.#progress === other.#progress &&
      Object.is(this.#error, other.#error)
    );
  }

  toString(): string {
    switch (this.#state) {
      case AbleState.idle:
        return 'Progressable(Idle)';
      case AbleState.busy:
        return this.#progress == null ? 'Progressable(Busy)' : `Progressable(Busy ${Math.round(this.#progress * 100)}%)`;
      case AbleState.success:
        return 'Progressable(Success)';
      case AbleState.error:
        return `Progressable(Error) : ${describeError(this.#error)}`;
    }
  }

  toJSON(): { state: AbleState; progress?: number; error?: string } {
    const json: { state: AbleState; progress?: number; error?: string } = { state: this.#state };
    if (this.#progress != null) json.progress = this.#progress;
    if (this.hasError) json.error = describeError(this.#error);
    return json;
  }
}

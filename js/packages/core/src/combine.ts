import { Fetchable } from './fetchable.js';
import { Progressable } from './progressable.js';
import { AbleState, combineStates } from './state.js';

type DataOf<F> = F extends Fetchable<infer D> ? D : never;

/** The data tuple of a list of Fetchables: `[Fetchable<A>, Fetchable<B>]` → `[A, B]`. */
export type CombinedData<T extends readonly Fetchable<unknown>[]> = { -readonly [K in keyof T]: DataOf<T[K]> };

/** The data record of a record of Fetchables: `{ a: Fetchable<A> }` → `{ a: A }`. */
export type CombinedRecord<T extends Record<string, Fetchable<unknown>>> = { -readonly [K in keyof T]: DataOf<T[K]> };

function firstError(values: readonly (Fetchable<unknown> | Progressable)[]): unknown {
  for (const v of values) if (v.hasError) return v.error;
  return undefined;
}

/**
 * Combines Fetchables into one holding a tuple of their data. Success only
 * when every input is success; otherwise the states combine with
 * {@link combineStates} and the first input that is an error gives the
 * error. Kept data is not carried (ADR-007).
 */
export function combineF<const T extends readonly Fetchable<unknown>[]>(...fetchables: T): Fetchable<CombinedData<T>> {
  const state = combineStates(...fetchables.map((f) => f.state));
  switch (state) {
    case AbleState.success:
      return Fetchable.success(fetchables.map((f) => f.data) as CombinedData<T>);
    case AbleState.error:
      return Fetchable.error(firstError(fetchables));
    case AbleState.busy:
      return Fetchable.busy();
    case AbleState.idle:
      return Fetchable.idle();
  }
}

/** Like {@link combineF}, with named inputs: `combineRecordF({ user: userF, posts: postsF })`. */
export function combineRecordF<const T extends Record<string, Fetchable<unknown>>>(fetchables: T): Fetchable<CombinedRecord<T>> {
  const keys = Object.keys(fetchables);
  const combined = combineF(...keys.map((k) => fetchables[k] as Fetchable<unknown>));
  return combined.mapSuccess((values) => {
    const record = Object.create(null) as Record<string, unknown>;
    keys.forEach((k, i) => (record[k] = values[i]));
    return record as CombinedRecord<T>;
  });
}

/**
 * Combines Progressables with the same precedence as {@link combineF}. When
 * the result is busy and every busy input reports progress, the progress is
 * their average (inputs already done count as 1).
 */
export function combineP(...progressables: readonly Progressable[]): Progressable {
  const state = combineStates(...progressables.map((p) => p.state));
  switch (state) {
    case AbleState.success:
      return Progressable.success();
    case AbleState.error:
      return Progressable.error(firstError(progressables));
    case AbleState.idle:
      return Progressable.idle();
    case AbleState.busy: {
      let sum = 0;
      for (const p of progressables) {
        if (p.success) sum += 1;
        else if (p.progress == null) return Progressable.busy();
        else sum += p.progress;
      }
      return Progressable.busy(sum / progressables.length);
    }
  }
}

/** Every input is a success. */
export const allSuccess = (values: readonly (Fetchable<unknown> | Progressable)[]): boolean => values.every((v) => v.success);
/** At least one input is a success. */
export const anySuccess = (values: readonly (Fetchable<unknown> | Progressable)[]): boolean => values.some((v) => v.success);
/** At least one input is busy. */
export const anyBusy = (values: readonly (Fetchable<unknown> | Progressable)[]): boolean => values.some((v) => v.busy);
/** At least one input is an error. */
export const anyError = (values: readonly (Fetchable<unknown> | Progressable)[]): boolean => values.some((v) => v.hasError);
/** Every input is idle or busy. */
export const allIdleOrBusy = (values: readonly (Fetchable<unknown> | Progressable)[]): boolean => values.every((v) => v.idleOrBusy);

import { Able } from './config.js';
import { Fetchable } from './fetchable.js';
import { Progressable } from './progressable.js';

/**
 * The Able state rule, as a type. Every field of a store's state is a
 * Fetchable (name ends in `F`) or a Progressable (name ends in `P`). Nothing
 * else: no plain values, no `F`-less names, no getters.
 *
 * ```ts
 * type CounterState = { countF: Fetchable<number>; saveP: Progressable }; // ok
 * type Bad = { count: number };            // error: not Fetchable/Progressable
 * type Bad2 = { countF: Progressable };    // error: an F field must be a Fetchable
 * ```
 *
 * A getter (`get dateF() { ... }`) cannot be told apart from a field by the
 * type system, so stores also check this at runtime ({@link validateAbleState}).
 */
export type AbleStateShape<S> = {
  readonly [K in keyof S]: K extends `${string}F`
    ? Fetchable<any>
    : K extends `${string}P`
      ? Progressable
      : never;
};

export class AbleStateError extends TypeError {
  override name = 'AbleStateError';
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Returns every way `state` breaks the Able state rule; empty when it follows it. */
export function ableStateProblems(state: unknown, allowedKeys?: ReadonlySet<string>): string[] {
  if (state === null || typeof state !== 'object' || Array.isArray(state)) {
    return ['State must be a plain object of Fetchable and Progressable fields.'];
  }
  const problems: string[] = [];
  const proto = Object.getPrototypeOf(state);
  if (proto !== Object.prototype && proto !== null) {
    problems.push(
      'State must be a plain object literal, not a class instance: a class can hide computed getters. ' +
        'Declare the state with a type, and derive computed values in the store or the component.',
    );
  }
  if (Object.getOwnPropertySymbols(state).length > 0) problems.push('State must not have symbol keys.');
  for (const key of Object.getOwnPropertyNames(state)) {
    const descriptor = Object.getOwnPropertyDescriptor(state, key)!;
    if (FORBIDDEN_KEYS.has(key)) {
      problems.push(`"${key}" is not allowed as a state field name.`);
      continue;
    }
    if (allowedKeys && !allowedKeys.has(key)) {
      problems.push(`"${key}" is not a field of this store's initial state. State fields cannot be added later.`);
      continue;
    }
    if (descriptor.get || descriptor.set) {
      problems.push(
        `"${key}" is a getter/setter. Able state fields hold Fetchable or Progressable values; they are never computed. ` +
          'Store the value, or derive it in the store with derive()/mirror(), or compute it where it is rendered.',
      );
      continue;
    }
    const value: unknown = descriptor.value;
    if (key.endsWith('F')) {
      if (!Fetchable.is(value)) problems.push(`"${key}" ends in F, so it must be a Fetchable; got ${describe(value)}.`);
    } else if (key.endsWith('P')) {
      if (!Progressable.is(value)) problems.push(`"${key}" ends in P, so it must be a Progressable; got ${describe(value)}.`);
    } else {
      const hint = Fetchable.is(value) ? ` Rename it "${key}F".` : Progressable.is(value) ? ` Rename it "${key}P".` : '';
      problems.push(`"${key}" must be a Fetchable (named ...F) or a Progressable (named ...P); got ${describe(value)}.${hint}`);
    }
  }
  return problems;
}

/** Applies {@link Able.validation} to the problems of `state`. */
export function validateAbleState(state: unknown, owner: string, allowedKeys?: ReadonlySet<string>): void {
  const problems = ableStateProblems(state, allowedKeys);
  if (problems.length === 0) return;
  const message = `${owner} breaks the Able state rule:\n- ${problems.join('\n- ')}`;
  if (Able.validation === 'warn') console.error(message);
  else throw new AbleStateError(message);
}

function describe(value: unknown): string {
  if (value === null) return 'null';
  if (Fetchable.is(value)) return 'a Fetchable';
  if (Progressable.is(value)) return 'a Progressable';
  if (typeof value === 'object') return `an object (${(value as object).constructor?.name ?? 'no prototype'})`;
  return `a ${typeof value}`;
}

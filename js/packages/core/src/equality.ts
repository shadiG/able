/** Compares two values for Able's change detection. */
export type Equals<T = unknown> = (a: T, b: T) => boolean;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * The default data equality: `Object.is`, plus a one-level comparison of
 * arrays and plain objects, so the tuples and records that combinators
 * build compare equal when their parts are the same references. Values that
 * know how to compare themselves (an `equals(other)` method, like Fetchable)
 * are asked.
 */
export function defaultEquals(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  const eq = (a as { equals?: unknown }).equals;
  if (typeof eq === 'function') return Boolean((eq as (o: unknown) => boolean).call(a, b));
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!itemEquals(a[i], b[i])) return false;
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    for (const k of ka) {
      if (!Object.prototype.hasOwnProperty.call(b, k) || !itemEquals(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
}

function itemEquals(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  const eq = a !== null && typeof a === 'object' ? (a as { equals?: unknown }).equals : undefined;
  return typeof eq === 'function' ? Boolean((eq as (o: unknown) => boolean).call(a, b)) : false;
}

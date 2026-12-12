/** One page from a paged source: its items, and the key of the next page (absent when this is the last). */
export interface PageResult<T> {
  items: readonly T[];
  nextPageKey?: unknown;
}

/**
 * Every item loaded so far from a paged source, and where to continue.
 * Held as `Fetchable<PagedList<T>>`; load pages with the store's
 * `executeNextPage`.
 */
export class PagedList<T> {
  private constructor(
    readonly items: readonly T[],
    readonly nextPageKey: unknown,
    readonly hasMore: boolean,
  ) {
    Object.freeze(this);
  }

  /** Nothing loaded yet; the first fetch uses `firstPageKey`. */
  static empty<T>(firstPageKey?: unknown): PagedList<T> {
    return new PagedList<T>(Object.freeze([]), firstPageKey, true);
  }

  /** A new list with `page`'s items added at the end. */
  append(page: PageResult<T>): PagedList<T> {
    const next = page.nextPageKey ?? undefined;
    return new PagedList<T>(Object.freeze([...this.items, ...page.items]), next, next !== undefined && next !== null);
  }

  equals(other: unknown): boolean {
    return (
      other instanceof PagedList &&
      other.hasMore === this.hasMore &&
      Object.is(other.nextPageKey, this.nextPageKey) &&
      other.items.length === this.items.length &&
      this.items.every((item, i) => Object.is(item, other.items[i]))
    );
  }

  toString(): string {
    return `PagedList(${this.items.length} items, ${this.hasMore ? `next: ${String(this.nextPageKey)}` : 'complete'})`;
  }
}

import { expect, it } from 'vitest';
import { AbleStore, Fetchable, PagedList } from '../src/index.js';
type State = { itemsF: Fetchable<string[]>; pagesF: Fetchable<PagedList<number>> };
class X extends AbleStore<State> {
  constructor() { super({ itemsF: Fetchable.idle(), pagesF: Fetchable.idle() }); }
  a() { return this.executeF((signal) => fetch('x', { signal }).then(() => ['a']), { into: 'itemsF', keepData: true }); }
  // @ts-expect-error a number cannot go into a Fetchable<string[]> field
  b() { return this.executeF(async () => 3, { into: 'itemsF' }); }
  c() { return this.executeNextPage({ into: 'pagesF', fetch: async () => ({ items: [1] }) }); }
}
class Y extends AbleStore<State> {
  constructor() { super({ itemsF: Fetchable.idle(), pagesF: Fetchable.idle() }); }
  t() { return this.executeF(async () => 3, { then: (f) => f.data.toFixed() }); }
  d() { return this.derive('itemsF', [this.select((s) => s.itemsF), this.select((s) => s.pagesF)], ([a, p]) => a.slice(p.items.length)); }
  m(o: Y) { return this.mirror(o.select((s) => s.itemsF), 'itemsF'); }
}

it('type-checks the execute helpers (see tsc)', () => {
  expect([X, Y]).toHaveLength(2);
});

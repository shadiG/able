import { afterEach, describe, expect, it, vi } from 'vitest';
import { Able, AbleStateError, AbleStore, ableStateProblems, Fetchable, Progressable } from '../src/index.js';

afterEach(() => Able.reset());

type GoodState = { countF: Fetchable<number>; saveP: Progressable };

class Good extends AbleStore<GoodState> {
  constructor() {
    super({ countF: Fetchable.idle(), saveP: Progressable.idle() });
  }
  set(n: number) {
    this.rebuild({ countF: Fetchable.success(n) });
  }
  sneak(patch: object) {
    this.rebuild(patch as Partial<GoodState>);
  }
}

describe('the Able state rule', () => {
  it('accepts Fetchable F fields and Progressable P fields', () => {
    expect(() => new Good()).not.toThrow();
  });

  it('rejects at compile time a plain field, a wrong suffix and a wrong type', () => {
    // @ts-expect-error a plain number is not allowed
    class A extends AbleStore<{ count: number }> {}
    // @ts-expect-error an F field must be a Fetchable
    class B extends AbleStore<{ countF: Progressable }> {}
    // @ts-expect-error a P field must be a Progressable
    class C extends AbleStore<{ saveP: Fetchable<number> }> {}
    // @ts-expect-error a Fetchable needs the F suffix
    class D extends AbleStore<{ count: Fetchable<number> }> {}
    expect([A, B, C, D]).toHaveLength(4);
  });

  it('rejects a getter at runtime, the case types cannot see', () => {
    const state = {
      countF: Fetchable.success(1),
      get dateF() {
        return Fetchable.success(new Date());
      },
    };
    class WithGetter extends AbleStore<{ countF: Fetchable<number>; dateF: Fetchable<Date> }> {
      constructor() {
        super(state);
      }
    }
    expect(() => new WithGetter()).toThrow(AbleStateError);
    expect(() => new WithGetter()).toThrow(/"dateF" is a getter/);
  });

  it('rejects a class instance as state', () => {
    class StateClass {
      countF = Fetchable.idle<number>();
      get doubleF() {
        return this.countF.mapSuccess((n) => n * 2);
      }
    }
    expect(ableStateProblems(new StateClass())[0]).toMatch(/not a class instance/);
  });

  it('rejects plain values, wrong suffixes and suggests a rename', () => {
    const problems = ableStateProblems({ count: 1, itemsF: [], user: Fetchable.idle() });
    expect(problems).toHaveLength(3);
    expect(problems[2]).toMatch(/Rename it "userF"/);
  });

  it('rejects unknown keys and prototype keys in rebuild', () => {
    const store = new Good();
    expect(() => store.sneak({ extraF: Fetchable.idle() })).toThrow(/not a field of this store's initial state/);
    expect(() => store.sneak(JSON.parse('{"__proto__": {"polluted": true}}'))).toThrow(AbleStateError);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(() => store.sneak({ countF: 3 })).toThrow(/must be a Fetchable/);
  });

  it('can only warn, and still never adds unknown keys', () => {
    Able.configure({ validation: 'warn' });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const store = new Good();
    store.sneak({ extraF: Fetchable.idle() });
    expect(log).toHaveBeenCalled();
    expect(Object.keys(store.state)).toEqual(['countF', 'saveP']);
    log.mockRestore();
  });

  it('freezes state so components cannot write to it', () => {
    const store = new Good();
    expect(() => {
      (store.state as Record<string, unknown>).countF = Fetchable.success(9);
    }).toThrow();
  });
});

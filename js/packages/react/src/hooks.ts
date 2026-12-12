import { createContext, createElement, useCallback, useContext, useEffect, useReducer, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { defaultEquals, type AbleStore, type Equals } from '@shadig/able-core';

type AnyStore = AbleStore<any>;
type StateOf<St> = St extends AbleStore<infer S> ? S : never;

/**
 * Subscribes a component to a store. With a selector, the component only
 * re-renders when the selected value changes (compared with `equals`,
 * default {@link defaultEquals}, which understands Fetchable and
 * Progressable).
 *
 * ```tsx
 * const todosF = useAble(store, (s) => s.todosF);
 * ```
 */
export function useAble<St extends AnyStore>(store: St): StateOf<St>;
export function useAble<St extends AnyStore, T>(store: St, selector: (state: StateOf<St>) => T, equals?: Equals<T>): T;
export function useAble<St extends AnyStore, T>(
  store: St,
  selector?: (state: StateOf<St>) => T,
  equals: Equals<T> = defaultEquals,
): T | StateOf<St> {
  const cache = useRef<{ state: unknown; value: T } | null>(null);
  const subscribe = useCallback((onChange: () => void) => store.subscribe(onChange), [store]);
  const getSnapshot = (): T | StateOf<St> => {
    const state = store.state as StateOf<St>;
    if (!selector) return state;
    const cached = cache.current;
    if (cached && cached.state === state) return cached.value;
    const value = selector(state);
    if (cached && equals(cached.value, value)) {
      cache.current = { state, value: cached.value };
      return cached.value;
    }
    cache.current = { state, value };
    return value;
  };
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * A store owned by the component: created on first render, disposed on
 * unmount. Safe under React StrictMode, which mounts, unmounts and mounts
 * again in development: a store disposed by that first unmount is replaced
 * by a fresh one. Changing `deps` creates a new store.
 *
 * ```tsx
 * const store = useStore(() => new TodosStore(api));
 * ```
 */
export function useStore<St extends AnyStore>(create: () => St, deps: readonly unknown[] = []): St {
  const [, forceRender] = useReducer((n: number) => n + 1, 0);
  const owned = useRef<{ store: St; deps: readonly unknown[] } | null>(null);
  if (owned.current === null || !sameDeps(owned.current.deps, deps)) {
    owned.current = { store: create(), deps };
  }
  const store = owned.current.store;
  useEffect(() => {
    if (store.disposed) {
      // StrictMode's simulated unmount disposed it: start over with a new one.
      owned.current = null;
      forceRender();
      return;
    }
    return () => store.dispose();
  }, [store]);
  return store;
}

function sameDeps(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
}

/**
 * A typed context for sharing a store with a subtree.
 *
 * ```tsx
 * export const Todos = createStoreContext<TodosStore>('TodosStore');
 * <Todos.Provider create={() => new TodosStore(api)}>...</Todos.Provider>
 * // A store you own elsewhere: <Todos.Context.Provider value={store}>
 * const store = Todos.useStore();
 * ```
 */
export function createStoreContext<St extends AnyStore>(name: string) {
  const Context = createContext<St | null>(null);
  Context.displayName = name;

  /** Creates the store, shares it with `children`, and disposes it on unmount. */
  function Provider(props: { create: () => St; deps?: readonly unknown[]; children?: ReactNode }) {
    const store = useStore(props.create, props.deps ?? []);
    return createElement(Context.Provider, { value: store }, props.children);
  }

  function useStoreFromContext(): St {
    const store = useContext(Context);
    if (!store) throw new Error(`${name}: no Provider above this component`);
    return store;
  }

  return { Provider, useStore: useStoreFromContext, Context };
}

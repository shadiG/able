// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Able, AbleStore, Fetchable, PagedList, Progressable } from '@shadig/able-core';
import {
  AbleUIProvider,
  createStoreContext,
  FetchableListView,
  FetchableView,
  PagedListView,
  ProgressableButton,
  useAble,
  useProgressableResult,
  useStore,
} from '../src/index.js';

afterEach(() => {
  cleanup();
  Able.reset();
});

type TodoState = { todosF: Fetchable<string[]>; addP: Progressable; filterF: Fetchable<string> };

class TodoStore extends AbleStore<TodoState> {
  disposeCount = 0;
  constructor(private api: { list: () => Promise<string[]>; add: (t: string) => Promise<void> }) {
    super({ todosF: Fetchable.idle(), addP: Progressable.idle(), filterF: Fetchable.success('') });
  }
  load() {
    return this.executeF(() => this.api.list(), { into: 'todosF', keepData: true, key: 'load' });
  }
  add(title: string) {
    return this.executeP(() => this.api.add(title), { into: 'addP', then: (p) => void (p.success && this.load()) });
  }
  setFilter(f: string) {
    this.rebuild({ filterF: Fetchable.success(f) });
  }
  protected override onDispose() {
    this.disposeCount++;
  }
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('useAble + FetchableView', () => {
  it('renders loading, then data, keeping data while reloading', async () => {
    let next = deferred<string[]>();
    const store = new TodoStore({ list: () => next.promise, add: async () => {} });
    function Todos() {
      const todosF = useAble(store, (s) => s.todosF);
      return (
        <FetchableView fetchable={todosF}>
          {(todos, { refreshing }) => <p>{todos.join(',') + (refreshing ? ' (refreshing)' : '')}</p>}
        </FetchableView>
      );
    }
    render(<Todos />);
    act(() => void store.load());
    expect(screen.getByRole('status').textContent).toMatch(/Loading/);
    await act(async () => next.resolve(['a', 'b']));
    expect(screen.getByText('a,b')).toBeTruthy();
    next = deferred<string[]>();
    act(() => void store.load());
    expect(screen.getByText('a,b (refreshing)')).toBeTruthy();
  });

  it('does not re-render for unrelated fields', () => {
    const store = new TodoStore({ list: async () => [], add: async () => {} });
    const renders = vi.fn();
    function Todos() {
      useAble(store, (s) => s.todosF);
      renders();
      return null;
    }
    render(<Todos />);
    act(() => store.setFilter('x'));
    expect(renders).toHaveBeenCalledTimes(1);
  });

  it('shows a generic error by default, and a custom one when configured', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const store = new TodoStore({ list: async () => Promise.reject(new Error('SQL: secret table')), add: async () => {} });
    function Todos() {
      const todosF = useAble(store, (s) => s.todosF);
      return <FetchableView fetchable={todosF} onRetry={() => store.load()}>{() => null}</FetchableView>;
    }
    const { rerender } = render(<Todos />);
    await act(async () => void (await store.load().result));
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong');
    expect(screen.getByRole('alert').textContent).not.toContain('secret');
    rerender(
      <AbleUIProvider renderError={(e) => <em>custom: {String((e as Error).message)}</em>}>
        <Todos />
      </AbleUIProvider>,
    );
    expect(screen.getByText(/custom: SQL/)).toBeTruthy();
    vi.restoreAllMocks();
  });
});

describe('useStore', () => {
  it('creates one live store under StrictMode and disposes it on unmount', () => {
    const created: TodoStore[] = [];
    function App() {
      const store = useStore(() => {
        const s = new TodoStore({ list: async () => [], add: async () => {} });
        created.push(s);
        return s;
      });
      const filterF = useAble(store, (s) => s.filterF);
      return <p data-disposed={String(store.disposed)}>{filterF.data || 'none'}</p>;
    }
    const { unmount } = render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    expect(screen.getByText('none').getAttribute('data-disposed')).toBe('false');
    const live = created.filter((s) => !s.disposed);
    expect(live).toHaveLength(1);
    unmount();
    expect(created.every((s) => s.disposed)).toBe(true);
  });
});

describe('createStoreContext', () => {
  it('shares one store with the subtree', async () => {
    const Todos = createStoreContext<TodoStore>('TodoStore');
    const api = { list: async () => ['x'], add: async () => {} };
    function Child() {
      const store = Todos.useStore();
      const todosF = useAble(store, (s) => s.todosF);
      return <button onClick={() => store.load()}>{todosF.dataOrNull?.join() ?? 'empty'}</button>;
    }
    render(
      <Todos.Provider create={() => new TodoStore(api)}>
        <Child />
      </Todos.Provider>,
    );
    await act(async () => fireEvent.click(screen.getByText('empty')));
    expect(screen.getByText('x')).toBeTruthy();
  });

  it('throws a clear error without a Provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Todos = createStoreContext<TodoStore>('TodoStore');
    function Child() {
      Todos.useStore();
      return null;
    }
    expect(() => render(<Child />)).toThrow(/TodoStore: no Provider/);
    vi.restoreAllMocks();
  });
});

describe('ProgressableButton + useProgressableResult', () => {
  it('disables while busy and reports success once', async () => {
    const save = deferred<void>();
    const store = new TodoStore({ list: async () => [], add: () => save.promise });
    const onSuccess = vi.fn();
    function Add() {
      const addP = useAble(store, (s) => s.addP);
      useProgressableResult(addP, { onSuccess });
      return (
        <ProgressableButton progressable={addP} busyContent="Saving…" onClick={() => store.add('t')}>
          Add
        </ProgressableButton>
      );
    }
    render(<Add />);
    act(() => fireEvent.click(screen.getByText('Add')));
    const button = screen.getByText('Saving…') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    await act(async () => save.resolve());
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });
});

describe('lists', () => {
  it('renders items and the empty state', () => {
    const { rerender } = render(
      <FetchableListView fetchable={Fetchable.success(['a', 'b'])} itemKey={(i) => i} renderItem={(i) => <span>{i}</span>} />,
    );
    expect(screen.getByText('b')).toBeTruthy();
    rerender(<FetchableListView fetchable={Fetchable.success<string[]>([])} itemKey={(i) => i} renderItem={(i) => i} empty={() => 'nothing'} />);
    expect(screen.getByText('nothing')).toBeTruthy();
  });

  it('keeps pages on screen while the next one loads', () => {
    function Pages() {
      const [f, setF] = useState(Fetchable.success(PagedList.empty<number>(0).append({ items: [1, 2], nextPageKey: 1 })));
      return (
        <PagedListView
          fetchable={f}
          autoLoad={false}
          itemKey={(n) => n}
          renderItem={(n) => <span>item {n}</span>}
          onLoadMore={() => setF(f.toRefreshing())}
        />
      );
    }
    render(<Pages />);
    act(() => fireEvent.click(screen.getByText('Load more')));
    expect(screen.getByText('item 2')).toBeTruthy();
    expect(screen.getByRole('status')).toBeTruthy();
  });
});

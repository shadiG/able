# Able for TypeScript and React

The Able concepts from the Dart package, for TypeScript and React:

- **`@shadig/able-core`** — `Fetchable<D>`, `Progressable`, combining, `AbleStore` (the counterpart of
  `AbleCubit`), paging, retry. No dependencies; works with any framework.
- **`@shadig/able-react`** — `useAble`, `useStore`, `createStoreContext`, and components that render
  Fetchables and Progressables.

The behavior both ports share is specified in [`../spec`](../spec/README.md).

## Install (from GitHub, not npm)

These packages are not published to npm; they live only in this repository. Each release is a
`js-v*` tag, and the release workflow attaches both packages to that GitHub Release as tarballs:

```sh
npm install \
  https://github.com/shadiG/able/releases/download/js-v0.1.0/shadig-able-core-0.1.0.tgz \
  https://github.com/shadiG/able/releases/download/js-v0.1.0/shadig-able-react-0.1.0.tgz
```

For a private repository, download the two `.tgz` files from the release page (or with
`gh release download js-v0.1.0 -R shadiG/able`) and install them by path. To build them yourself
instead: `cd js && npm ci && npm run build && npm pack -w @shadig/able-core -w @shadig/able-react`.

To cut a release: bump `version` in both `packages/*/package.json`, then push a tag
`git tag js-v0.1.1 && git push origin js-v0.1.1`.

Both packages are marked `"private": true`, so `npm publish` refuses them by accident.

## The state rule

Every field of a store's state is a `Fetchable` named `...F` or a `Progressable` named `...P`.
Nothing else: no plain values, no getters.

```ts
type CartState = {
  itemsF: Fetchable<Item[]>;
  totalF: Fetchable<number>;   // derived, but stored: see derive() below
  checkoutP: Progressable;
};

type Wrong = {
  count: number;                    // compile error: not a Fetchable/Progressable
  itemsF: Progressable;             // compile error: an F field must be a Fetchable
  get totalF(): Fetchable<number>;  // runtime AbleStateError: getters are not allowed
};
```

It is enforced twice:

1. **At compile time.** `AbleStore<S>` requires `S extends AbleStateShape<S>`, so a wrong field
   type or suffix is a type error.
2. **At runtime.** The constructor and every `rebuild` reject getters, class instances (which can
   hide getters), unknown or prototype keys, and wrong values, with an `AbleStateError` that says
   how to fix it. `Able.configure({ validation: 'warn' })` logs instead of throwing, for a
   gradual migration; unknown keys are still never added.

## Quick start (React)

```tsx
import { AbleStore, Fetchable, Progressable } from '@shadig/able-core';
import { FetchableListView, ProgressableButton, useAble, useStore } from '@shadig/able-react';

type TodosState = { todosF: Fetchable<Todo[]>; addP: Progressable };

class TodosStore extends AbleStore<TodosState> {
  constructor(private api: TodoApi) {
    super({ todosF: Fetchable.idle(), addP: Progressable.idle() });
  }

  load() {
    // busy, then success or error, written to todosF. keepData keeps the list on screen while
    // reloading; key cancels a load still running (its fetch is aborted through `signal`).
    return this.executeF((signal) => this.api.list(signal), { into: 'todosF', keepData: true, key: 'load' });
  }

  add(title: string) {
    return this.executeP(() => this.api.add(title), {
      into: 'addP',
      isExpectedError: (e) => e instanceof ValidationError, // shown in state, not reported
      then: (p) => p.success && this.load(),
    });
  }
}

function Todos({ api }: { api: TodoApi }) {
  const store = useStore(() => new TodosStore(api));     // disposed on unmount
  const todosF = useAble(store, (s) => s.todosF);        // re-renders only when todosF changes
  const addP = useAble(store, (s) => s.addP);
  useEffect(() => void store.load(), [store]);

  return (
    <>
      <FetchableListView
        fetchable={todosF}
        itemKey={(t) => t.id}
        renderItem={(t) => <li>{t.title}</li>}
        container={(items) => <ul>{items}</ul>}
        empty={() => <p>Nothing to do.</p>}
        onRetry={() => store.load()}
      />
      <ProgressableButton progressable={addP} busyContent="Adding…" onClick={() => store.add('New')}>
        Add
      </ProgressableButton>
    </>
  );
}
```

Configure once at startup:

```ts
Able.configure({
  onUnexpectedError: (error, { store, type }) => reportToSentry(error),
  observer: { onRebuild: (store, prev, next) => devLog(store.constructor.name, next) },
});
```

and the loading/error UI for a subtree with `<AbleUIProvider renderLoading={…} renderError={…}>`.

## From Dart to TypeScript

| Dart | TypeScript |
|---|---|
| `AbleCubit<S>` | `AbleStore<S>` (state is a plain object type, not a built_value class) |
| `rebuild(state.rebuild((b) => b..xF = f))` | `this.rebuild({ xF: f })` |
| `executeF(() => repo.load(), then: (f) => rebuild(...))` | `this.executeF((signal) => repo.load(signal), { into: 'xF' })` or `{ then }` |
| `Stream<Fetchable<T>>` | `Source<Fetchable<T>>` (any `subscribe`-able, RxJS included) |
| `otherCubit.mapFStream((s) => s.xF).distinct()` | `otherStore.select((s) => s.xF)` (distinct built in) |
| `executeSF(..., takeOnce: false)` | `this.mirror(source, 'xF')` |
| `combine5FStreams(...).switchMapOnSuccessF(...)` | `this.derive('xF', [sources], (data) => ...)` |
| `combine2F(f1: a, f2: b)` | `combineF(a, b)` or `combineRecordF({ a, b })` |
| `asFuture(cubit)` | `firstSuccess(source)` |
| `executeNextPage` / `FetchablePagedListWidget` | `executeNextPage` / `<PagedListView>` |
| `FetchableWidget`, `FetchableListWidget` | `<FetchableView>`, `<FetchableListView>` |
| `ProgressableButton` | `<ProgressableButton>` |
| `ProgressablesResultPresenter` | `useProgressableResult(p, { onSuccess, onError })` |
| `Able.initialize(...)` | `Able.configure(...)` + `<AbleUIProvider>` |
| `AbleObserver` | `AbleObserver` |
| `withRetry` | `withRetry` (abortable, optional jitter) |

## Beyond the Dart version

- `derive()`: a stored, derived field, recomputed when its inputs change, with stale
  computations cancelled.
- `debounceMs` on any execution (with a `key`): for search-as-you-type.
- Every task gets an `AbortSignal`; cancelling (by key, or disposing the store) aborts it.
- `combineRecordF` for named inputs; `combineP` averages progress.
- `Execution.result`: a promise of an execution's last value, handy in tests.

## Security notes

- State objects and values are frozen; components cannot write to state, and `rebuild` and the
  `execute*` methods are `protected`, so only the store changes its own state.
- `rebuild` never adds keys, so `__proto__`/`constructor` and other injected keys (from parsed
  JSON, for example) are rejected instead of polluting the state or a prototype.
- The default error UI never shows `error.message`, which may carry server internals; showing it
  is an explicit `renderError`. `toJSON()` reduces errors to their name and message, no stacks.
- Errors are never swallowed: without a handler they go to `console.error`; a handler or observer
  that throws cannot break a store.
- Cancelled work is aborted, not just ignored, so a late response cannot overwrite newer state.
- No runtime dependencies.

## Develop

```sh
cd js
npm install
npm run check   # typecheck, tests (incl. ../spec/conformance), build
```

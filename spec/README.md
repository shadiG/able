# Able specification

What every Able port (Dart/Flutter, TypeScript/React, and any future one) must do the same way,
so the concepts, names and behavior carry over between languages. The Dart package in `lib/` is
the reference implementation; the ADRs in `knowledge/decisions/` explain why. A port may add
features, but it must not change anything below.

`conformance/` holds language-neutral test vectors. Each port's test suite reads them; the
TypeScript one is `js/packages/core/test/conformance.test.ts`.

## 1. Values

Two immutable value types share four states: `idle`, `busy`, `success`, `error`.

| | `Fetchable<D>` | `Progressable` |
|---|---|---|
| For | async work with a result | an action with no result |
| success carries | `data: D` | nothing |
| busy carries | optional kept data (ADR-007) | optional `progress` in [0, 1] |
| error carries | any error, `null`/`undefined` included, plus optional kept data | any error |

- State checks: `idle`, `busy`, `success`, `hasError`, `idleOrBusy`. A port never asks
  "is the error non-null" to detect an error: `error(null)` is a real error.
- `data` throws outside success; `dataOrNull` does not.
- Kept data: `toRefreshing()` and `keepingDataOf(previous)` let busy/error keep the last success
  data, read with `hasLatestData`, `latestData`, `latestDataOrNull`; `refreshing` is busy with
  kept data. There is no fifth state. Vectors: `conformance/kept-data.json`.
- `when` handles every state (exhaustive); `maybeWhen` has `orElse`.
- `mapSuccess` maps success and kept data. `asProgressable()` / `asFetchable(data)` convert.
- Equality is structural: state, data or kept data, error, progress.

## 2. Combining

Combining several values (`combine2F`…`combine9F` in Dart, `combineF(...)` in TypeScript) gives
success only when all are success. Otherwise the state is the highest of
**error > idle > busy > success**, and the error is the first input in error. Kept data is not
carried. Vectors: `conformance/combine.json`.

## 3. The state rule

A store's state (Dart: the `AbleCubit`'s state class; TypeScript: the `AbleStore`'s state object)
holds **only** Fetchable and Progressable fields:

- a `Fetchable<D>` field is named with an `F` suffix (`itemsF`), a `Progressable` with a `P`
  suffix (`saveP`);
- no plain fields (`int count`, `String query`): a synchronous value is a `Fetchable` that is
  already a success (`query.asFetchable()`);
- no computed getters (`int get dateF`, `get totalF()`): a derived value is either stored by the
  store (derive it from other fields and write it) or computed where it is displayed.

Dart enforces this with ADR-009 (`knowledge/decisions`). Why: every value a screen shows then has the same four states, the same rendering, and the same
error handling, and nothing a screen reads can hide work or go stale. Ports enforce the rule as
early as their language allows (TypeScript: the type system plus a runtime check; Dart: lints).
Vectors: `conformance/state-rule.json`.

## 4. Stores

A store (Dart `AbleCubit`, TypeScript `AbleStore`) exposes its current state and change
notifications, and changes state only through:

- `rebuild` — replaces the state (Dart) or some fields (TypeScript). Ignored after the store is
  closed/disposed. A change that leaves every field equal notifies nobody.
- `executeF` / `executeP` — run an async task, presenting it as busy then success/error.
- `executeSF` / `executeSP` — present a source (Dart `Stream`, TypeScript `Source`) of values.
  `takeOnce` (default true) stops after the first success.
- A `key` cancels the running execution with the same key, so only the latest result lands.
  A keyed execution can be debounced (Dart `debounce:`, TypeScript `debounceMs`), and
  `isExecuting(key)` tells whether one is running.
- Errors are never thrown into the UI: a failed source becomes an error value. Unless the
  execution's `isExpectedError` matches, it is also reported to the app-wide handler. A handler
  or observer that throws never breaks the store.
- Closing/disposing a store cancels every execution.

## 5. Paging

`PagedList<T>` holds the items so far, the next page key and `hasMore`; it lives in a
`Fetchable<PagedList<T>>` field. Loading the next page keeps the loaded items (refreshing),
does nothing when a page is already loading or there is no next page, and a refresh restarts from
the first page key while keeping the old items until it arrives.

## Ports

| Port | Where | Status |
|---|---|---|
| Dart / Flutter | `lib/` | reference |
| TypeScript (any framework) | `js/packages/core` | 0.1.0 |
| React | `js/packages/react` | 0.1.0 |

Proposed next: Kotlin (Jetpack Compose, `StateFlow`) and Swift (SwiftUI, `@Observable`). Both map
directly: sealed classes / enums with associated values for the two value types, a base
`ViewModel`/`ObservableObject` for the store, coroutines/`Task` cancellation for keys.
Vue, Svelte, Solid and Angular can use `@shadig/able-core` as is, since stores only need a `subscribe`.

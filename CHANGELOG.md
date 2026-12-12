## 0.3.0

The state rule is now enforced, plus hardening and a few features. Tests are in
`test/hardening_test.dart` and `able_lints/test/rules_test.dart`.

### Breaking
* Requires Dart 3.13 and Flutter 3.47: Material widgets now come from `package:material_ui`
  (`package:flutter/material.dart` is deprecated). `built_collection` 5 and 6 are both accepted.
* `withRetry` throws `ArgumentError` for invalid arguments in release builds too (was an assert).

### Added
* **`able_state_field_not_able`** (error) and **`able_state_field_suffix`** (warning) in
  `able_lints`: every `AbleCubit` state field must be a `Fetchable<D>` or a `Progressable`, named
  with an `F`/`P` suffix. See ADR-009 and `CONTRIBUTING.md`.
* `debounce:` on `executeF`/`executeSF`/`executeP`/`executeSP` (with a `key`).
* `AbleCubit.isExecuting(key)`.
* `FetchableSelector<C, S, D>`: a `BlocSelector` + `FetchableWidget` in one widget.
* `withRetry(jitter:, random:)`.

### Fixed / hardened
* Finished `execute*` subscriptions were kept until the cubit closed; they are now released when
  their stream is done (a long-lived business cubit no longer grows with every call).
* `ExceptionHandler.handleException` runs handlers on a copy (a handler may unsubscribe itself)
  and isolates a throwing handler; the error goes to the zone. Subscribing the same handler twice
  no longer calls it twice.
* An `AbleObserver` that throws no longer breaks `rebuild` or error reporting.
* `Stream<Fetchable>.asFuture` / `Stream<Progressable>.asFuture` complete with a `StateError` when
  the stream ends without a result, instead of never completing.
* The default `FetchablePagedListWidget` error footer no longer renders the raw exception text,
  which could leak server or stack details to users; it uses `Able.configs.errorWidget` or a
  generic message.
* `PagedList.append` ends the list when a source returns no items and the same cursor, instead of
  requesting the same page forever.
* `ProgressablesResultPresenter` no longer calls `onSuccess` after its widget is disposed.
* Machine-specific Flutter files with local paths (`local.properties`, `Generated.xcconfig`,
  `ephemeral/`) are no longer tracked.
* CI runs with read-only repository permissions.

### Packaging
* MIT license (was a TODO), pub.dev metadata (`repository`, `issue_tracker`, `topics`) and a
  `.pubignore` that keeps platform runners, `able_lints` and tooling out of the archive.

## 0.2.0

New features. Each has tests in `test/features_test.dart`; docs are in `rules/patterns.md`
items 21-27.

### Added
* **Keep data while reloading.** A busy or error `Fetchable` can keep an earlier success's data:
  `toRefreshing()`, `keepingDataOf(previous)`, `latestData`, `latestDataOrNull`, `hasLatestData`,
  `refreshing`. `FetchableWidget` and the list widgets render kept data while busy
  (`showLatestDataWhileBusy`, default true). See ADR-007.
* **`when` / `maybeWhen`** on `Fetchable` and `Progressable`, for exhaustive handling of the four
  states.
* **Cancel by key.** `executeF`/`executeSF`/`executeP`/`executeSP` take `key:`; a new call with the
  same key cancels the previous one. `AbleCubit.cancelExecution(key)`.
* **Pagination.** `PagedList<T>`, `PageResult<T>`, `executeNextPage` and
  `FetchablePagedListWidget<T>`, with loading and retry footers.
* **Progress.** `Progressable.busy(progress:)`, `Progressable.progress`, and
  `futureAsProgressableWithProgress`.
* **`ProgressableButton`**, disabled with a spinner (determinate when progress is known) while
  busy; takes a `builder` for app-specific buttons.
* **List widgets.** `separatorBuilder` on `FetchableListWidget`; new `FetchableSliverGrid` and
  `FetchableListView` (a box `ListView`).
* **`withRetry`**: retry a `Future` with exponential backoff and a `retryIf` filter.
* **`combineAllF` / `combineAllP`** and their `*Streams` versions, for any number of inputs.
* **`AbleObserver`**, set with `Able.initialize(observer:)` or `Able.observer`: sees every rebuild
  and every `execute*` error, including whether it was expected.
* **Testing.** `package:able/testing.dart` with matchers (`isSuccessF`, `isRefreshingF`,
  `isErrorP`, ...) and `Able.resetForTest()`.
* **`ExceptionHandler.subscribe`** now returns a function that unsubscribes; `unsubscribe(handler)`.
* **`able_lints`**, a separate analyzer-plugin package: `able_then_without_rebuild`,
  `able_mirror_missing_take_once_false`, `able_mirror_missing_distinct`. See ADR-008.
* CI workflow for the package, `able_lints` and both examples.

### Changed
* `Fetchable` equality and `hashCode` include kept data.
* New dependency: `matcher` (used only by `package:able/testing.dart`).

### Fixed
* `rules/patterns.md` item 6 suggested a `SliverToBoxAdapter` in `FetchableListWidget.buildError`,
  which would nest a sliver inside a sliver; it now says to return a box widget.

## 0.1.0

Bug-fix release. Every fix has a regression test in `test/regression_test.dart`.

### Behavior changes
* `AbleState +` (and so every `combineNF`/`combineNP`) now lets an error take precedence over
  idle and busy, so a failure shows as soon as any input fails instead of waiting for the others.
  See `knowledge/decisions/ADR-006-errors-win-when-combining.md`.
* `executeSP(onSuccessP:)` now starts the second action only after the first succeeds. Before,
  both started at once.
* `Fetchable` equality ignores the type argument: `Fetchable<int?>.success(null)` equals
  `Fetchable<Null>.success(null)`.

### Fixes
* `asFuture` (Fetchable and Progressable) stops listening after an error, so a later success no
  longer throws `Bad state: Future already completed`.
* `Able.initialize(onError:)` is now actually called; `ExceptionHandler()` no longer clears it.
* `presentP` reports errors as `AbleType.progressable` instead of `AbleType.fetchable`.
* `combine7F`, `combine8F` and `combine9F` include `f6` in the combined state.
* `Function().asProgressable()` now calls the function.
* `emptyP` is a getter returning a new stream each time, so it can be listened to more than once.
* `rebuild` does nothing once the cubit is closed, instead of throwing when async work finishes
  after its screen is gone.
* `ProgressablesResultPresenter` subscribes in `initState`, so it no longer misses changes made
  before the first frame ends.
* `Fetchable.error(null)` / `Progressable.error(null)` are handled as errors by the widgets,
  `ProgressablesResultPresenter` and the combinators, instead of throwing.
* `AbleType` is exported, so `handleException` callbacks can name it.

### Added
* `switchMapOnSuccessF`: like `flatMapOnSuccessF`, but a new upstream value cancels the previous
  inner stream, so a slow result for an old input can't overwrite a newer one (search results).
  `flatMapOnSuccessF` is unchanged.

### Removed or deprecated
* Removed `presentF`'s unused `doIf` parameter and `mapPStream`'s unused type parameter.
* Deprecated `Stream.executeF(cubit, ...)` and `Stream.executeP(cubit, ...)`, which ignore the
  stream they are called on. Call `executeF`/`executeP` on the cubit instead.

### Package
* Real `pubspec.yaml` description; SDK constraint `>=3.0.0 <4.0.0`, Flutter `>=3.10.0` (the
  package uses Dart 3 records).

## 0.0.1

* Initial release.

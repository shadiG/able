# Contributing to able

Read this before changing the package, an example, or an app built on it.

## The one rule everyone must know

**Every field of an `AbleCubit` state is a `Fetchable<D>` or a `Progressable`. Nothing else.**

```dart
// WRONG                                 // RIGHT
int get dateF;                           Fetchable<int> get dateF;
bool get isEditing;                      Fetchable<bool> get isEditingF;
Fetchable<User>? get userF;              Fetchable<User> get userF;    // starts as Fetchable.idle()
String get title => '$first $last';      Fetchable<String> get titleF; // computed in the cubit
```

- Wrap synchronous values: `5.asFetchable()`, `Fetchable<Region?>.success(null)`.
- Compute derived values in the cubit (`combineNFStreams`, `mapSuccess`) and store them as their
  own `Fetchable`; don't add getters to the state.
- Name `Fetchable` fields with an `F` suffix and `Progressable` fields with a `P` suffix.

This is enforced, not just documented: `able_lints` reports a wrong type as the **error**
`able_state_field_not_able` and a missing suffix as the warning `able_state_field_suffix`. CI runs
`dart analyze` on every example and fails on either. The reasons are in
`knowledge/decisions/ADR-009-state-fields-are-fetchable-or-progressable.md`.

## Enable the lints in every app

```yaml
# analysis_options.yaml
plugins:
  able_lints:
    path: ../able/able_lints   # or a git source
```

Run `dart analyze`, not `flutter analyze`: only `dart analyze` runs analyzer plugins.

## Before you open a pull request

```sh
flutter pub get && flutter analyze lib test && flutter test        # the package
(cd able_lints && dart pub get && dart analyze && dart test)       # the lints
dart run tool/validate_knowledge.dart                              # rules/ and knowledge/
```

- New behavior needs a test in `test/`; a new lint needs tests in `able_lints/test/`.
- Update `rules/`, `knowledge/` and `CHANGELOG.md` with the change (see `SKILL.md`,
  "Knowledge maintenance").
- Never commit machine-specific files (`local.properties`, `Generated.xcconfig`, `ephemeral/`):
  they contain local paths. `.gitignore` excludes them.
- Default UI must not show raw exception text to end users; route errors through
  `Able.configs.errorWidget` or an app-provided builder.

# ADR-009: State fields are only Fetchable or Progressable, enforced by a lint

## Status
Accepted (0.3.0)

## Context
`rules/state-management.md` already said every piece of *async* state is a `Fetchable<D>` or a
`Progressable`, and the `F`/`P` suffix was a convention "not enforced by the package". In practice
state classes still picked up plain fields such as `int get dateF` (a suffix promising a
`Fetchable` that isn't one) or `bool get isEditing`. Each one is a field the widgets, the
`combine*F` family, `mapFStream` and the test matchers can't handle like the others, and the
mistake was only caught, if at all, in review. The project owner asked for the rule to cover
every field and to be enforced so that every contributor knows it.

## Decision
- Every field of an `AbleCubit` state — own or inherited from an app class, abstract or concrete,
  field or getter — MUST be a non-nullable `Fetchable<D>` or `Progressable` (or a subtype).
  `static` members are exempt; members inherited from the SDK, `built_value` and `able` are
  ignored.
- A `Fetchable` field's name ends with `F`, a `Progressable` field's with `P`.
- `able_lints` enforces both: `able_state_field_not_able` (severity error) and
  `able_state_field_suffix` (warning). Unlike the earlier rules (ADR-008), these resolve types:
  the state class is found as the type argument of `AbleCubit` in the cubit's supertypes, so
  subclasses of `AbleCubit` are covered too.
- A field declared in the analyzed file is reported at its name; one declared elsewhere
  (inherited, or a state class in another file) is reported at the cubit's `extends` clause.

## Consequences
- Synchronous values are wrapped (`5.asFetchable()`); derived values are computed in the cubit and
  stored as their own `Fetchable`. Slightly more ceremony for trivial fields, in exchange for one
  vocabulary everywhere.
- `dart analyze` fails on the error, so CI blocks a state that breaks the rule (`flutter analyze`
  does not run plugins, see ADR-008).
- A deliberate exception is written as `// ignore: able_state_field_not_able` on the line, which
  makes it visible in review.

## Alternatives
- Documentation only: rejected, it was already documented and still broken.
- A runtime assertion in `AbleCubit`: rejected; Flutter has no reflection, so it could not inspect
  the state's fields.
- Name-based matching like ADR-008: rejected here, because the rule is about types; the type of
  `int get dateF` can't be read from its name.

## Related Rules
- rules/state-management.md ("The state field rule")
- rules/anti-patterns.md (#2)
- rules/patterns.md (item 27)

## Related Concepts
- [[AbleLints]]
- [[Fetchable]]
- [[Progressable]]

import 'package:analyzer/analysis_rule/analysis_rule.dart';
import 'package:analyzer/analysis_rule/rule_context.dart';
import 'package:analyzer/analysis_rule/rule_visitor_registry.dart';
import 'package:analyzer/dart/ast/ast.dart';
import 'package:analyzer/dart/ast/visitor.dart';
import 'package:analyzer/dart/element/element.dart';
import 'package:analyzer/dart/element/nullability_suffix.dart';
import 'package:analyzer/dart/element/type.dart';
import 'package:analyzer/error/error.dart';

/// The kind of value a state field may hold.
enum StateFieldKind { fetchable, progressable }

/// One getter (or field) a cubit state exposes.
class StateField {
  StateField(this.getter, this.kind, {required this.nullable});

  final GetterElement getter;

  /// What the field holds, or null when it is neither a `Fetchable` nor a
  /// `Progressable`.
  final StateFieldKind? kind;

  /// Whether the declared type is nullable (`Fetchable<int>?`).
  final bool nullable;

  String get name => getter.name ?? '';

  String get typeDisplay => getter.returnType.getDisplayString();
}

/// The state type of [cubit] when it is an `AbleCubit`, directly or through
/// a subclass; null otherwise.
InterfaceElement? ableCubitStateOf(ClassElement cubit) {
  for (final supertype in [cubit.thisType, ...cubit.allSupertypes]) {
    if (supertype.element.name != 'AbleCubit' || supertype.typeArguments.isEmpty) continue;
    final state = supertype.typeArguments.first;
    return state is InterfaceType ? state.element : null;
  }
  return null;
}

/// Libraries whose members a state may inherit without breaking the rule:
/// the SDK (`hashCode`, `runtimeType`) and built_value's own interfaces.
bool _isFrameworkLibrary(LibraryElement library) {
  final uri = library.uri;
  if (uri.isScheme('dart')) return true;
  if (!uri.isScheme('package') || uri.pathSegments.isEmpty) return false;
  return const {'built_value', 'built_collection', 'able'}.contains(uri.pathSegments.first);
}

/// Every instance getter [state] exposes, its own and inherited ones, except
/// those that come from the SDK or built_value.
List<StateField> stateFieldsOf(InterfaceElement state) {
  final fields = <StateField>[];
  final seen = <String>{};
  for (final type in [state.thisType, ...state.allSupertypes]) {
    final element = type.element;
    if (_isFrameworkLibrary(element.library)) continue;
    for (final getter in element.getters) {
      final name = getter.name;
      if (getter.isStatic || name == null || !seen.add(name)) continue;
      final returnType = getter.returnType;
      fields.add(StateField(
        getter,
        _kindOf(returnType),
        nullable: returnType.nullabilitySuffix == NullabilitySuffix.question,
      ));
    }
  }
  return fields;
}

StateFieldKind? _kindOf(DartType type) {
  if (type is! InterfaceType) return null;
  for (final t in [type, ...type.element.allSupertypes]) {
    switch (t.element.name) {
      case 'Fetchable':
        return StateFieldKind.fetchable;
      case 'Progressable':
        return StateFieldKind.progressable;
    }
  }
  return null;
}

/// Calls [onField] for every field of every `AbleCubit` state in the unit.
/// [declaredHere] says whether the field is declared in the file being
/// analyzed, so it can be reported at its own name; otherwise the cubit's
/// `extends` clause is the place to report it.
class _StateVisitor extends SimpleAstVisitor<void> {
  _StateVisitor(this.context, this.onField);

  final RuleContext context;
  final void Function(StateField field, ClassDeclaration cubit, {required bool declaredHere}) onField;

  /// Fields already reported in this unit, so two cubits sharing one state
  /// don't report it twice.
  final _reported = <GetterElement>{};

  @override
  void visitClassDeclaration(ClassDeclaration node) {
    final cubit = node.declaredFragment?.element;
    if (cubit == null) return;
    final state = ableCubitStateOf(cubit);
    if (state == null || _isFrameworkLibrary(state.library)) return;

    final currentPath = context.currentUnit?.file.path;
    for (final field in stateFieldsOf(state)) {
      if (!_reported.add(field.getter)) continue;
      final declaredIn = _declaringFragment(field.getter)?.libraryFragment?.source.fullName;
      onField(field, node, declaredHere: currentPath != null && declaredIn == currentPath);
    }
  }
}

Fragment? _declaringFragment(GetterElement getter) {
  final variable = getter.variable;
  // A field's getter is synthetic; its name lives on the field.
  if (getter.isOriginVariable) return variable.firstFragment;
  return getter.firstFragment;
}

/// Reports [field] at its own name when declared in this file, otherwise at
/// the `AbleCubit<...>` the cubit extends.
void _report(AnalysisRule rule, StateField field, ClassDeclaration cubit, List<Object> arguments,
    {required bool declaredHere}) {
  final fragment = _declaringFragment(field.getter);
  final offset = fragment?.nameOffset;
  if (declaredHere && offset != null) {
    rule.reportAtOffset(offset, field.name.length, arguments: arguments);
  } else {
    rule.reportAtNode(cubit.extendsClause?.superclass ?? cubit, arguments: arguments);
  }
}

/// Flags an `AbleCubit` state field that is not a `Fetchable<D>` or a
/// `Progressable`, such as `int get dateF` or `bool get isLoading`.
///
/// Every value a screen reads goes through the same four states (idle, busy,
/// success, error), so the widgets, `combine*F` and `mapFStream` work the
/// same for all of them. A plain value is wrapped: `Fetchable<int> get countF`
/// holding `5.asFetchable()`. Derived values are computed in the cubit and
/// stored as their own `Fetchable`, not as a getter on the state.
class StateFieldNotAble extends AnalysisRule {
  static const LintCode code = LintCode(
    'able_state_field_not_able',
    "The state field '{0}' has type '{1}'; every AbleCubit state field must be a 'Fetchable<D>' or a 'Progressable'.",
    correctionMessage: "Wrap it: 'Fetchable<{1}> get {2}' holding 'value.asFetchable()', or a 'Progressable' for an action without a result.",
    severity: DiagnosticSeverity.ERROR,
  );

  StateFieldNotAble()
      : super(
          name: 'able_state_field_not_able',
          description: "An AbleCubit state field that is not a 'Fetchable<D>' or a 'Progressable'.",
        );

  @override
  DiagnosticCode get diagnosticCode => code;

  @override
  void registerNodeProcessors(RuleVisitorRegistry registry, RuleContext context) {
    registry.addClassDeclaration(
      this,
      _StateVisitor(context, (field, cubit, {required declaredHere}) {
        if (field.kind != null && !field.nullable) return;
        final suggested = field.name.endsWith('F') ? field.name : '${field.name}F';
        _report(this, field, cubit, [field.name, field.typeDisplay, suggested], declaredHere: declaredHere);
      }),
    );
  }
}

/// Flags an `AbleCubit` state field whose name does not say what it holds:
/// a `Fetchable` ends with `F` (`countriesF`), a `Progressable` with `P`
/// (`saveP`). The suffix tells a reader, at the call site, which helpers and
/// widgets apply.
class StateFieldSuffix extends AnalysisRule {
  static const LintCode code = LintCode(
    'able_state_field_suffix',
    "The state field '{0}' holds a {1}, so its name should end with '{2}'.",
    correctionMessage: "Rename it to '{3}'.",
    severity: DiagnosticSeverity.WARNING,
  );

  StateFieldSuffix()
      : super(
          name: 'able_state_field_suffix',
          description: "A Fetchable state field not ending with 'F', or a Progressable not ending with 'P'.",
        );

  @override
  DiagnosticCode get diagnosticCode => code;

  @override
  void registerNodeProcessors(RuleVisitorRegistry registry, RuleContext context) {
    registry.addClassDeclaration(
      this,
      _StateVisitor(context, (field, cubit, {required declaredHere}) {
        final kind = field.kind;
        if (kind == null) return;
        final (typeName, suffix) = switch (kind) {
          StateFieldKind.fetchable => ('Fetchable', 'F'),
          StateFieldKind.progressable => ('Progressable', 'P'),
        };
        if (field.name.endsWith(suffix)) return;
        _report(this, field, cubit, [field.name, typeName, suffix, '${field.name}$suffix'], declaredHere: declaredHere);
      }),
    );
  }
}

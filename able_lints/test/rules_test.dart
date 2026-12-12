// test_reflective_loader finds tests by their 'test_' prefix.
// ignore_for_file: non_constant_identifier_names

import 'package:able_lints/src/mirror_missing_distinct.dart';
import 'package:able_lints/src/mirror_missing_take_once_false.dart';
import 'package:able_lints/src/state_fields.dart';
import 'package:able_lints/src/then_without_rebuild.dart';
import 'package:analyzer_testing/analysis_rule/analysis_rule.dart';
import 'package:analyzer_testing/src/analysis_rule/pub_package_resolution.dart';
import 'package:test_reflective_loader/test_reflective_loader.dart';

void main() {
  defineReflectiveSuite(() {
    defineReflectiveTests(ThenWithoutRebuildTest);
    defineReflectiveTests(MirrorMissingTakeOnceFalseTest);
    defineReflectiveTests(MirrorMissingDistinctTest);
    defineReflectiveTests(StateFieldNotAbleTest);
    defineReflectiveTests(StateFieldSuffixTest);
  });
}

/// Minimal stand-ins for Able's API. The rules match on names, so these only
/// need to type-check.
const _stubs = r'''
extension StreamStubs<T> on Stream<T> {
  Stream<T> distinct() => this;
  Stream<R> map<R>(R Function(T) convert) => throw 0;
}
class Fetchable<T> {}
class State {
  Fetchable<int> get countF => Fetchable();
  State rebuild(void Function(dynamic) updates) => this;
}
class Cubit {
  State state = State();
  void rebuild(State next) {}
  Stream<Fetchable<int>> mapFStream(Fetchable<int> Function(State) select) => throw 0;
  void executeF(Future<int> Function() f, {void Function(Fetchable<int>)? then, bool takeOnce = true}) {}
  void executeSF(Stream<Fetchable<int>> s, {void Function(Fetchable<int>)? then, bool takeOnce = true}) {}
}
''';

mixin _Helpers on PubPackageResolutionTest {
  /// The code under test, wrapped in a cubit method.
  String inCubit(String body) => '$_stubs\nclass MyCubit extends Cubit {\n  final Cubit other = Cubit();\n  void run() {\n$body\n  }\n}\n';
}

extension on AnalysisRuleTest {
  /// A lint on the last occurrence of [snippet]: the code under test comes
  /// after the stubs, which may use the same names.
  ExpectedDiagnostic lintAt(String code, String snippet) {
    final offset = code.lastIndexOf(snippet);
    assert(offset >= 0, 'snippet not found: $snippet');
    return lint(offset, snippet.length);
  }
}

@reflectiveTest
class ThenWithoutRebuildTest extends AnalysisRuleTest with _Helpers {
  @override
  void setUp() {
    rule = ThenWithoutRebuild();
    super.setUp();
  }

  Future<void> test_buildsStateWithoutEmitting() async {
    final code = inCubit(r'''
    executeF(() async => 1, then: (countF) => state.rebuild((b) => b..countF = countF));''');
    await assertDiagnostics(code, [lintAt(code, '(countF) => state.rebuild((b) => b..countF = countF)')]);
  }

  Future<void> test_emits() async {
    await assertNoDiagnostics(inCubit(r'''
    executeF(() async => 1, then: (countF) => rebuild(state.rebuild((b) => b..countF = countF)));'''));
  }

  Future<void> test_emitsThroughThis() async {
    await assertNoDiagnostics(inCubit(r'''
    executeF(() async => 1, then: (countF) { this.rebuild(state.rebuild((b) => b..countF = countF)); });'''));
  }

  Future<void> test_thenWithoutAnyState() async {
    await assertNoDiagnostics(inCubit(r'''
    final seen = [];
    executeF(() async => 1, then: seen.add);
    executeF(() async => 1, then: (countF) => seen.add(countF));'''));
  }
}

@reflectiveTest
class MirrorMissingTakeOnceFalseTest extends AnalysisRuleTest with _Helpers {
  @override
  void setUp() {
    rule = MirrorMissingTakeOnceFalse();
    super.setUp();
  }

  Future<void> test_mirrorWithoutTakeOnceFalse() async {
    final code = inCubit(r'''
    executeSF(other.mapFStream((s) => s.countF).distinct(),
        then: (countF) => rebuild(state.rebuild((b) => b..countF = countF)));''');
    await assertDiagnostics(code, [lintAt(code, 'executeSF')]);
  }

  Future<void> test_mirrorWithTakeOnceFalse() async {
    await assertNoDiagnostics(inCubit(r'''
    executeSF(other.mapFStream((s) => s.countF).distinct(),
        then: (countF) => rebuild(state.rebuild((b) => b..countF = countF)), takeOnce: false);'''));
  }

  Future<void> test_ownFieldIsNotAMirror() async {
    await assertNoDiagnostics(inCubit(r'''
    executeSF(mapFStream((s) => s.countF), then: (countF) => rebuild(state.rebuild((b) => b..countF = countF)));'''));
  }

  Future<void> test_oneShotReadWithoutWritingState() async {
    await assertNoDiagnostics(inCubit(r'''
    final seen = [];
    executeSF(other.mapFStream((s) => s.countF), then: seen.add);'''));
  }
}

@reflectiveTest
class MirrorMissingDistinctTest extends AnalysisRuleTest with _Helpers {
  @override
  void setUp() {
    rule = MirrorMissingDistinct();
    super.setUp();
  }

  Future<void> test_liveWithoutDistinct() async {
    final code = inCubit(r'''
    executeSF(other.mapFStream((s) => s.countF),
        then: (countF) => rebuild(state.rebuild((b) => b..countF = countF)), takeOnce: false);''');
    await assertDiagnostics(code, [lintAt(code, 'mapFStream')]);
  }

  Future<void> test_liveWithDistinct() async {
    await assertNoDiagnostics(inCubit(r'''
    executeSF(other.mapFStream((s) => s.countF).distinct(),
        then: (countF) => rebuild(state.rebuild((b) => b..countF = countF)), takeOnce: false);'''));
  }

  Future<void> test_distinctAfterMap() async {
    await assertNoDiagnostics(inCubit(r'''
    executeSF(other.mapFStream((s) => s.countF).map((f) => f).distinct(),
        then: (countF) => rebuild(state.rebuild((b) => b..countF = countF)), takeOnce: false);'''));
  }

  Future<void> test_oneShotNeedsNoDistinct() async {
    await assertNoDiagnostics(inCubit(r'''
    executeSF(other.mapFStream((s) => s.countF), then: (countF) => rebuild(state.rebuild((b) => b..countF = countF)));'''));
  }
}

/// Stand-ins for the types the state-field rules resolve.
const _stateStubs = r'''
class Fetchable<T> {}
class SuccessFetchable<T> extends Fetchable<T> {}
class Progressable {}
class AbleCubit<S> {
  AbleCubit(this.state);
  S state;
}
''';

/// [stateBody] as the body of `MyState`, the state of an `AbleCubit`.
String _withCubit(String stateBody, {String header = 'abstract class MyState'}) =>
    '$_stateStubs\n$header {\n$stateBody\n}\nclass MyCubit extends AbleCubit<MyState> { MyCubit(super.state); }\n';

@reflectiveTest
class StateFieldNotAbleTest extends AnalysisRuleTest {
  @override
  void setUp() {
    rule = StateFieldNotAble();
    super.setUp();
  }

  Future<void> test_plainGetterIsFlagged() async {
    final code = _withCubit('''
  Fetchable<int> get countF;
  int get dateF;''');
    await assertDiagnostics(code, [lintAt(code, 'dateF')]);
  }

  Future<void> test_fieldsAndComputedGettersAreFlagged() async {
    final code = _withCubit('''
  MyState(this.loading);
  final bool loading;
  String get title => 'x';
  final Progressable saveP = Progressable();''', header: 'class MyState');
    await assertDiagnostics(code, [lintAt(code, 'loading'), lintAt(code, 'title')]);
  }

  Future<void> test_nullableFetchableIsFlagged() async {
    final code = _withCubit('  Fetchable<int>? get countF;');
    await assertDiagnostics(code, [lintAt(code, 'countF')]);
  }

  Future<void> test_inheritedFieldIsFlagged() async {
    final code = _withCubit('  Fetchable<int> get countF;',
        header: 'abstract class Base {\n  int get pageSize;\n}\nabstract class MyState implements Base');
    await assertDiagnostics(code, [lintAt(code, 'pageSize')]);
  }

  Future<void> test_subclassOfAbleCubitIsChecked() async {
    final code = '''$_stateStubs
abstract class MyState {
  double get ratioF;
}
class BaseCubit<S> extends AbleCubit<S> { BaseCubit(super.state); }
class MyCubit extends BaseCubit<MyState> { MyCubit(super.state); }
''';
    await assertDiagnostics(code, [lintAt(code, 'ratioF')]);
  }

  Future<void> test_fetchableAndProgressableAreFine() async {
    await assertNoDiagnostics(_withCubit('''
  Fetchable<int> get countF;
  SuccessFetchable<String> get nameF;
  Progressable get saveP;
  static int get pageSize => 20;'''));
  }

  Future<void> test_classNotUsedAsCubitStateIsIgnored() async {
    await assertNoDiagnostics('$_stateStubs\nabstract class Entity {\n  int get id;\n}\n');
  }
}

@reflectiveTest
class StateFieldSuffixTest extends AnalysisRuleTest {
  @override
  void setUp() {
    rule = StateFieldSuffix();
    super.setUp();
  }

  Future<void> test_missingSuffixes() async {
    final code = _withCubit('''
  Fetchable<int> get count;
  Progressable get save;
  Fetchable<int> get okF;
  Progressable get okP;''');
    await assertDiagnostics(code, [lintAt(code, 'count'), lintAt(code, 'save')]);
  }

  Future<void> test_fetchableEndingWithPIsFlagged() async {
    final code = _withCubit('  Fetchable<int> get stepP;');
    await assertDiagnostics(code, [lintAt(code, 'stepP')]);
  }

  Future<void> test_plainTypesAreLeftToTheOtherRule() async {
    await assertNoDiagnostics(_withCubit('  int get count;'));
  }
}

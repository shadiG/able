import 'dart:async';
import 'dart:math' as math;

import 'package:able/able.dart';
import 'package:able/testing.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

class _State {
  const _State(this.countF);

  final Fetchable<int> countF;
}

class _Cubit extends AbleCubit<_State> {
  _Cubit() : super(_State(Fetchable.idle()));

  void setCount(Fetchable<int> countF) => rebuild(_State(countF));
}

class _ThrowingObserver extends AbleObserver {
  @override
  void onRebuild(AbleCubit cubit, Object? previous, Object? next) => throw StateError('observer bug');
}

void main() {
  setUp(() => Able.initialize());
  tearDown(Able.resetForTest);

  group('keyed execution', () {
    test('isExecuting is true while running and false once done', () async {
      final cubit = _Cubit();
      final gate = Completer<int>();
      cubit.executeF(() => gate.future, key: #load, then: cubit.setCount);
      expect(cubit.isExecuting(#load), isTrue);
      gate.complete(3);
      await pumpEventQueue();
      expect(cubit.isExecuting(#load), isFalse);
      expect(cubit.state.countF, isSuccessF(3));
      await cubit.close();
    });

    test('debounce runs only the last of quick successive calls', () async {
      final cubit = _Cubit();
      final calls = <int>[];
      for (final q in [1, 2, 3]) {
        cubit.executeF(
          () async {
            calls.add(q);
            return q;
          },
          key: #search,
          debounce: const Duration(milliseconds: 20),
          then: cubit.setCount,
        );
      }
      await Future<void>.delayed(const Duration(milliseconds: 60));
      expect(calls, [3]);
      expect(cubit.state.countF, isSuccessF(3));
      await cubit.close();
    });

    test('debounce without a key is rejected', () {
      final cubit = _Cubit();
      expect(
        () => cubit.executeF(() async => 1, debounce: const Duration(milliseconds: 1)),
        throwsArgumentError,
      );
      cubit.close();
    });
  });

  test('asFuture fails instead of hanging when the stream ends without a result', () async {
    final cubit = _Cubit();
    await expectLater(Stream<Fetchable<int>>.value(Fetchable.busy()).asFuture(cubit), throwsStateError);
    await expectLater(Stream<Progressable>.value(Progressable.busy()).asFuture(cubit), throwsStateError);
    await cubit.close();
  });

  group('exception handlers', () {
    test('a throwing handler does not stop the others', () async {
      final seen = <Object?>[];
      final zoneErrors = <Object>[];
      await runZonedGuarded(() async {
        ExceptionHandler().subscribe((e, s, t) => throw StateError('handler bug'));
        ExceptionHandler().subscribe((e, s, t) => seen.add(e));
        ExceptionHandler().handleException('boom', StackTrace.current, AbleType.fetchable);
      }, (e, s) => zoneErrors.add(e));
      expect(seen, ['boom']);
      expect(zoneErrors.single, isStateError);
    });

    test('a handler can unsubscribe itself while handling', () {
      late void Function() unsubscribe;
      var calls = 0;
      unsubscribe = ExceptionHandler().subscribe((e, s, t) {
        calls++;
        unsubscribe();
      });
      ExceptionHandler().handleException('a', StackTrace.current, AbleType.fetchable);
      ExceptionHandler().handleException('b', StackTrace.current, AbleType.fetchable);
      expect(calls, 1);
    });
  });

  test('a throwing observer does not break rebuild', () async {
    final zoneErrors = <Object>[];
    final cubit = _Cubit();
    Able.observer = _ThrowingObserver();
    runZonedGuarded(() => cubit.setCount(Fetchable.success(1)), (e, s) => zoneErrors.add(e));
    expect(cubit.state.countF, isSuccessF(1));
    expect(zoneErrors.single, isStateError);
    await cubit.close();
  });

  group('withRetry', () {
    test('rejects invalid arguments in every build mode', () {
      expect(() => withRetry(() async => 1, maxAttempts: 0), throwsArgumentError);
      expect(() => withRetry(() async => 1, backoffFactor: 0.5), throwsArgumentError);
      expect(() => withRetry(() async => 1, jitter: 2), throwsArgumentError);
      expect(() => withRetry(() async => 1, initialDelay: const Duration(seconds: -1)), throwsArgumentError);
    });

    test('retries with jitter until success', () async {
      var attempts = 0;
      final result = await withRetry(
        () async {
          if (++attempts < 3) throw Exception('flaky');
          return 'ok';
        },
        initialDelay: const Duration(milliseconds: 1),
        jitter: 0.5,
        random: math.Random(1),
      );
      expect(result, 'ok');
      expect(attempts, 3);
    });
  });

  test('a paged source stuck on one cursor ends the list', () {
    final first = PagedList<int>.empty(firstPageKey: 'c1').append(const PageResult(items: [1], nextPageKey: 'c2'));
    expect(first.hasMore, isTrue);
    final stuck = first.append(const PageResult(items: [], nextPageKey: 'c2'));
    expect(stuck.hasMore, isFalse);
  });

  testWidgets('FetchableSelector renders the selected field and follows it', (tester) async {
    final cubit = _Cubit();
    await tester.pumpWidget(MaterialApp(
      home: BlocProvider.value(
        value: cubit,
        child: FetchableSelector<_Cubit, _State, int>(
          select: (s) => s.countF,
          buildSuccess: (_, count) => Text('count $count'),
          buildBusy: (_) => const Text('busy'),
        ),
      ),
    ));
    expect(find.text('busy'), findsOneWidget);
    cubit.setCount(Fetchable.success(7));
    await tester.pump();
    expect(find.text('count 7'), findsOneWidget);
    await cubit.close();
  });
}

import 'dart:async';

import 'package:able/able.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:rxdart/rxdart.dart';

class AbleCubit<State> extends Cubit<State> {
  final _compositeSubscription = CompositeSubscription();
  final _keyedSubscriptions = <Object, StreamSubscription>{};

  AbleCubit(super.initialState);

  /// closes StreamSubscription together with Cubit
  StreamSubscription closeWithCubit(StreamSubscription subscription) {
    if (!_compositeSubscription.isDisposed) {
      _compositeSubscription.add(subscription);
    }
    return subscription;
  }

  @override
  Future<void> close() {
    if (!_compositeSubscription.isDisposed) {
      _compositeSubscription.dispose();
    }
    _keyedSubscriptions.clear();
    return super.close();
  }

  /// Forgets [subscription] once its stream is done, so a long-lived cubit
  /// doesn't keep every finished call alive until it closes.
  void _forget(StreamSubscription subscription) {
    if (!_compositeSubscription.isDisposed) {
      _compositeSubscription.remove(subscription, shouldCancel: false);
    }
    _keyedSubscriptions.removeWhere((_, s) => identical(s, subscription));
  }

  /// Cancels the running `execute*` call started with [key], if any. Its
  /// `then:` gets no further values.
  void cancelExecution(Object key) {
    final previous = _keyedSubscriptions.remove(key);
    if (previous != null && !_compositeSubscription.isDisposed) {
      _compositeSubscription.remove(previous);
    }
  }

  /// Whether an `execute*` call started with [key] is still running.
  bool isExecuting(Object key) => _keyedSubscriptions.containsKey(key);

  /// Starts a subscription; with a [key], first cancels the previous one
  /// started with the same key.
  StreamSubscription _startKeyed(Object? key, StreamSubscription Function() start) {
    if (key == null) return start();
    cancelExecution(key);
    // Dart never reports a stream done during `listen`, so this runs before
    // `_forget` can.
    final subscription = start();
    _keyedSubscriptions[key] = subscription;
    return subscription;
  }

  Stream<Progressable> doIf({
    required Stream<Progressable> ifP,
    required Stream<Fetchable<bool>> condition,
    Stream<Progressable>? elseP,
  }) {
    return futureAsProgressable(
      () async {
        final doIt = await condition.asFuture(this);
        if (doIt) {
          return ifP.asFuture(this);
        } else {
          return elseP?.asFuture(this) ?? Future.value(null);
        }
      },
    );
  }

  Stream<Fetchable<T>> mapFStream<T>(Fetchable<T> Function(State m) s) =>
      stream.startWith(state).map(s);

  Stream<Progressable> mapPStream(Progressable Function(State m) s) =>
      stream.startWith(state).map(s);

  /// Emits [state]. Ignored once the cubit is closed, so async work that
  /// finishes after its screen is gone does not throw.
  void rebuild(State state) {
    if (isClosed) return;
    final previous = this.state;
    emit(state);
    if (previous != state) {
      _notifyObserver((observer) => observer.onRebuild(this, previous, state));
    }
  }
}

/// Calls [notify] on [Able.observer], if any. An observer that throws is
/// reported to the zone instead of breaking the cubit that called it.
void _notifyObserver(void Function(AbleObserver observer) notify) {
  final observer = Able.observer;
  if (observer == null) return;
  try {
    notify(observer);
  } catch (e, s) {
    Zone.current.handleUncaughtError(e, s);
  }
}

/// Listens to [stream] for [cubit]: the subscription is cancelled when the
/// cubit closes and forgotten as soon as the stream is done.
StreamSubscription<T> _listenFor<T>(
  AbleCubit cubit,
  Stream<T> stream,
  void Function(T value)? onData,
  void Function(Object e, StackTrace s) onError, {
  void Function()? onDone,
}) {
  late final StreamSubscription<T> subscription;
  subscription = stream.listen(
    onData,
    onError: onError,
    onDone: () {
      cubit._forget(subscription);
      onDone?.call();
    },
  );
  cubit.closeWithCubit(subscription);
  return subscription;
}

extension AbleCubitFStreamExtensions<T> on Stream<Fetchable<T>> {
  /// Wraps Stream errors with Fetchable.error(e). If error is unexpected one
  /// then throws it into our error handler [mainErrorHandler]
  StreamSubscription presentF(
    AbleCubit cubit,
    Function(Fetchable<T> F)? onData, {
    void Function(dynamic e, StackTrace s)? onUnexpectedError,
    bool Function(dynamic e)? isExpectedError,
  }) {
    return _presentF(cubit, this, onData, onUnexpectedError: onUnexpectedError, isExpectedError: isExpectedError);
  }

  @Deprecated('Ignores the stream it is called on. Call executeF on the cubit instead.')
  StreamSubscription executeF<SP>(
    AbleCubit cubit,
    Future<SP> Function() future, {
    void Function(Fetchable<SP> resultF)? then,
    void Function(dynamic e, StackTrace s)? onUnexpectedError,
    bool Function(dynamic e)? isExpectedError,
  }) =>
      futureAsFetchable(future).presentF(
        cubit,
        then,
        onUnexpectedError: onUnexpectedError,
        isExpectedError: isExpectedError,
      );

  Stream<Fetchable<T>> takeOnceSuccess() =>
      takeWhileInclusive((m) => !m.success);

  Future<T> asFuture(
    AbleCubit cubit,
  ) async {
    final completer = Completer<T>();

    // Stops at the first success or error, so a later value can't complete twice.
    _presentF<T>(
      cubit,
      takeWhileInclusive((f) => !f.success && !f.hasError),
      (F) {
        if (completer.isCompleted) return;
        if (F.success) {
          return completer.complete(F.data);
        }
        if (F.hasError) {
          return completer.completeError(F.error);
        }
      },
      // A stream that ends without a result would otherwise leave the caller
      // waiting forever.
      onDone: () {
        if (!completer.isCompleted) completer.completeError(StateError('The stream ended without a result.'));
      },
    );
    return completer.future;
  }
}

extension AbleCubitPStreamExtension on Stream<Progressable> {
  /// Wraps Stream errors with Progressable.error(e). If error is unexpected one
  /// then throws it into our error handler [mainErrorHandler]
  StreamSubscription presentP(
    AbleCubit cubit,
    void Function(Progressable P)? onData, {
    void Function(dynamic e, StackTrace s)? onUnexpectedError,
    bool Function(dynamic e)? isExpectedError,
  }) {
    return _presentP(cubit, this, onData, onUnexpectedError: onUnexpectedError, isExpectedError: isExpectedError);
  }

  @Deprecated('Ignores the stream it is called on. Call executeP on the cubit instead.')
  StreamSubscription executeP(
    AbleCubit cubit,
    Future Function() future, {
    void Function(Progressable resultP)? then,
    void Function(dynamic e, StackTrace s)? onUnexpectedError,
    bool Function(dynamic e)? isExpectedError,
  }) =>
      futureAsProgressable(future).presentP(
        cubit,
        then,
        onUnexpectedError: onUnexpectedError,
        isExpectedError: isExpectedError,
      );

  Stream<Progressable> takeOnceSuccess() =>
      takeWhileInclusive((m) => !m.success);

  Future<bool> asFuture(
    AbleCubit cubit,
  ) async {
    final completer = Completer<bool>();

    // Stops at the first success or error, so a later value can't complete twice.
    _presentP(
      cubit,
      distinct().takeWhileInclusive((p) => !p.success && !p.hasError),
      (P) {
        if (completer.isCompleted) return;
        if (P.success) {
          return completer.complete(true);
        }
        if (P.hasError) {
          return completer.completeError(P.error);
        }
      },
      onDone: () {
        if (!completer.isCompleted) completer.completeError(StateError('The stream ended without a result.'));
      },
    );
    return completer.future;
  }
}

/// The `execute*` methods, called unqualified inside a cubit.
///
/// Each takes an optional `key`: starting a call with a key first cancels the
/// running call with the same key, so only the latest one reaches `then:`.
/// Use it for actions a user can re-trigger before the last one finishes (a
/// search, a filter): `executeF(() => repo.search(q), key: #search, then: ...)`.
///
/// With a `debounce` as well, the call waits that long before it starts; a
/// newer call with the same key in the meantime replaces it, so typing
/// "flutter" fires one search, not seven:
/// `executeF(() => repo.search(q), key: #search, debounce: const Duration(milliseconds: 300), then: ...)`.
extension AbleCubitExt<T> on AbleCubit<T> {
  StreamSubscription executeF<SP>(
    Future<SP> Function() future, {
    void Function(Fetchable<SP> resultF)? then,
    void Function(dynamic e, StackTrace s)? onUnexpectedError,
    bool Function(dynamic e)? isExpectedError,
    bool takeOnce = true,
    Object? key,
    Duration? debounce,
  }) =>
      executeSF(
        futureAsFetchable(future),
        then: then,
        onUnexpectedError: onUnexpectedError,
        isExpectedError: isExpectedError,
        takeOnce: takeOnce,
        key: key,
        debounce: debounce,
      );

  StreamSubscription executeSF<SP>(
    Stream<Fetchable<SP>> fetchable, {
    void Function(Fetchable<SP> resultF)? then,
    void Function(dynamic e, StackTrace s)? onUnexpectedError,
    bool Function(dynamic e)? isExpectedError,
    bool takeOnce = true,
    Object? key,
    Duration? debounce,
  }) =>
      _startKeyed(
        key,
        () => _debounced(debounce, key, takeOnce ? fetchable.takeOnceSuccess() : fetchable).presentF(
          this,
          then,
          onUnexpectedError: onUnexpectedError,
          isExpectedError: isExpectedError,
        ),
      );

  StreamSubscription executeP(
    Future Function() future, {
    void Function(Progressable resultP)? then,
    void Function(dynamic e, StackTrace s)? onUnexpectedError,
    bool Function(dynamic e)? isExpectedError,
    bool takeOnce = true,
    Object? key,
    Duration? debounce,
  }) =>
      executeSP(
        futureAsProgressable(future),
        then: then,
        onUnexpectedError: onUnexpectedError,
        isExpectedError: isExpectedError,
        takeOnce: takeOnce,
        key: key,
        debounce: debounce,
      );

  StreamSubscription executeSP(
    Stream<Progressable> progressable, {
    void Function(Progressable resultP)? then,
    Stream<Progressable> Function()? onSuccessP,
    void Function(dynamic e, StackTrace s)? onUnexpectedError,
    bool Function(dynamic e)? isExpectedError,
    bool takeOnce = true,
    Object? key,
    Duration? debounce,
  }) {
    var source = takeOnce ? progressable.takeOnceSuccess() : progressable;
    if (onSuccessP != null) {
      // onSuccessP starts only once the first action succeeds.
      source = source.switchMap((p) => p.success ? onSuccessP() : Stream.value(p));
    }
    return _startKeyed(
      key,
      () => _debounced(debounce, key, source).presentP(
        this,
        then,
        onUnexpectedError: onUnexpectedError,
        isExpectedError: isExpectedError,
      ),
    );
  }
}

StreamSubscription _presentF<T>(
  AbleCubit cubit,
  Stream<Fetchable<T>> stream,
  void Function(Fetchable<T> F)? onData, {
  void Function(dynamic e, StackTrace s)? onUnexpectedError,
  bool Function(dynamic e)? isExpectedError,
  void Function()? onDone,
}) =>
    _listenFor<Fetchable<T>>(
      cubit,
      stream,
      onData,
      (e, s) {
        onData?.call(Fetchable.error(e));
        _reportError(cubit, e, s, AbleType.fetchable, isExpectedError, onUnexpectedError);
      },
      onDone: onDone,
    );

StreamSubscription _presentP(
  AbleCubit cubit,
  Stream<Progressable> stream,
  void Function(Progressable P)? onData, {
  void Function(dynamic e, StackTrace s)? onUnexpectedError,
  bool Function(dynamic e)? isExpectedError,
  void Function()? onDone,
}) =>
    _listenFor<Progressable>(
      cubit,
      stream,
      onData,
      (e, s) {
        onData?.call(Progressable.error(e));
        _reportError(cubit, e, s, AbleType.progressable, isExpectedError, onUnexpectedError);
      },
      onDone: onDone,
    );

/// Routes an `execute*` error: to the observer, and when [isExpectedError]
/// doesn't match, to [onUnexpectedError] and the global exception handlers.
void _reportError(
  AbleCubit cubit,
  Object e,
  StackTrace s,
  AbleType type,
  bool Function(dynamic e)? isExpectedError,
  void Function(dynamic e, StackTrace s)? onUnexpectedError,
) {
  final isExpected = isExpectedError != null && isExpectedError(e);
  _notifyObserver((observer) => observer.onError(cubit, e, s, type, expected: isExpected));
  if (!isExpected) {
    onUnexpectedError?.call(e, s);
    ExceptionHandler().handleException(e, s, type);
  }
}

/// [source], started only after [debounce] when one is given. Cancelling the
/// subscription during the wait means [source] is never listened to.
Stream<S> _debounced<S>(Duration? debounce, Object? key, Stream<S> source) {
  if (debounce == null) return source;
  if (key == null) {
    throw ArgumentError.value(debounce, 'debounce', 'needs a key, so a newer call can replace a waiting one');
  }
  if (debounce.isNegative) throw ArgumentError.value(debounce, 'debounce', 'must not be negative');
  return Stream<void>.fromFuture(Future<void>.delayed(debounce)).asyncExpand((_) => source);
}

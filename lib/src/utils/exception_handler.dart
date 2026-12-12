import 'dart:async';

import 'package:able/src/common/able_type.dart';

typedef HandleException = void Function(dynamic exception, StackTrace stackTrace, AbleType type);
typedef OnError = void Function(dynamic e, String? message);

class ExceptionHandler {
  OnError? onError;

  static final ExceptionHandler _handler = ExceptionHandler._internal();

  /// Returns the singleton. [onError] replaces the stored callback only when
  /// given, so obtaining the handler elsewhere never clears it.
  factory ExceptionHandler({OnError? onError}) {
    if (onError != null) {
      _handler.onError = onError;
    }
    return _handler;
  }

  ExceptionHandler._internal();

  /// Passes the error to every subscribed handler.
  ///
  /// Handlers run on a copy of the list, so one may unsubscribe itself while
  /// handling. A handler that throws does not stop the others: its error goes
  /// to the current zone's uncaught-error handler once they have all run.
  void handleException(dynamic exception, StackTrace stackTrace, AbleType type) {
    for (final handler in List.of(_exceptionHandlers)) {
      try {
        handler(exception, stackTrace, type);
      } catch (e, s) {
        Zone.current.handleUncaughtError(e, s);
      }
    }
  }

  final _exceptionHandlers = <HandleException>[];

  /// Adds [handler]. Returns a function that removes it again.
  /// Subscribing the same handler twice has no extra effect.
  void Function() subscribe(HandleException handler) {
    if (!_exceptionHandlers.contains(handler)) _exceptionHandlers.add(handler);
    return () => unsubscribe(handler);
  }

  /// Removes [handler]; does nothing if it isn't subscribed.
  void unsubscribe(HandleException handler) {
    _exceptionHandlers.remove(handler);
  }

  /// Removes every handler and the [onError] callback. Called by
  /// `Able.resetForTest`; not meant for app code.
  void reset() {
    _exceptionHandlers.clear();
    onError = null;
  }
}

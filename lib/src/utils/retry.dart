import 'dart:async';
import 'dart:math' as math;

/// Runs [task], retrying on failure with exponential backoff.
///
/// Tries at most [maxAttempts] times. The waits are [initialDelay], then
/// multiplied by [backoffFactor] each time, capped at [maxDelay]. With
/// [jitter] (0 to 1), each wait is shortened by a random part of up to that
/// fraction, so many clients failing together don't retry in lockstep and
/// hammer the server at the same instant. [retryIf]
/// decides which errors are worth retrying (default: all); the last error is
/// rethrown when attempts run out or [retryIf] says no.
///
/// Composes with the rest of Able:
/// `futureAsFetchable(() => withRetry(() => repository.fetchAll()))`.
Future<T> withRetry<T>(
  Future<T> Function() task, {
  int maxAttempts = 3,
  Duration initialDelay = const Duration(milliseconds: 500),
  double backoffFactor = 2,
  Duration maxDelay = const Duration(seconds: 30),
  bool Function(Object error)? retryIf,
  double jitter = 0,
  math.Random? random,
}) async {
  // Checked in release builds too: a bad value would otherwise retry without
  // pause, or not at all.
  if (maxAttempts < 1) throw ArgumentError.value(maxAttempts, 'maxAttempts', 'must be at least 1');
  if (initialDelay.isNegative) throw ArgumentError.value(initialDelay, 'initialDelay', 'must not be negative');
  if (maxDelay < initialDelay) throw ArgumentError.value(maxDelay, 'maxDelay', 'must be at least initialDelay');
  if (backoffFactor.isNaN || backoffFactor < 1) {
    throw ArgumentError.value(backoffFactor, 'backoffFactor', 'must be at least 1');
  }
  if (jitter.isNaN || jitter < 0 || jitter > 1) throw ArgumentError.value(jitter, 'jitter', 'must be between 0 and 1');
  final rng = random ?? math.Random();
  var delay = initialDelay;
  for (var attempt = 1;; attempt++) {
    try {
      return await task();
    } catch (e) {
      final canRetry = attempt < maxAttempts && (retryIf?.call(e) ?? true);
      if (!canRetry) rethrow;
      final wait = jitter == 0 ? delay : delay * (1 - jitter * rng.nextDouble());
      await Future<void>.delayed(wait);
      delay = Duration(
        microseconds: math.min(delay.inMicroseconds * backoffFactor, maxDelay.inMicroseconds.toDouble()).round(),
      );
    }
  }
}

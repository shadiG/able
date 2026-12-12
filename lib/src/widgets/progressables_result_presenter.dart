import 'dart:async';

import 'package:able/able.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

class ProgressableResultPresenter<S> {
  final Progressable Function(S state) progressable;
  final String? Function(dynamic e)? errorToMessage;
  final bool Function(dynamic e)? shouldIgnoreMessage;
  final VoidCallback? onSuccess;
  final void Function(dynamic e)? onError;

  ProgressableResultPresenter({
    required this.progressable,
    this.errorToMessage,
    this.onSuccess,
    this.onError,
    this.shouldIgnoreMessage,
  });
}

class ProgressablesResultPresenter<C extends AbleCubit<S>, S> extends StatefulWidget {
  final Widget child;
  final List<ProgressableResultPresenter<S>> presenters;

  const ProgressablesResultPresenter({
    required this.presenters,
    required this.child,
    super.key,
  });

  @override
  State<ProgressablesResultPresenter<C, S>> createState() => _ProgressablesResultPresenterState<C, S>();
}

class _ProgressablesResultPresenterState<C extends AbleCubit<S>, S> extends State<ProgressablesResultPresenter<C, S>> {
  late List<Progressable> lastProgressables;

  StreamSubscription<S>? cubitSubscription;

  @override
  void initState() {
    super.initState();
    final cubit = context.read<C>();
    lastProgressables = cubitStateToProgressables(cubit.state);
    // Subscribe now rather than after the first frame, so no change is missed.
    cubitSubscription = cubit.stream.listen((state) {
      _handleCubitStateChanges(state);
      lastProgressables = cubitStateToProgressables(state);
    });
  }

  @override
  void dispose() {
    cubitSubscription?.cancel();
    super.dispose();
  }

  List<Progressable> cubitStateToProgressables(S state) {
    return widget.presenters.map((p) => p.progressable(state)).toList();
  }

  void _handleCubitStateChanges(S s) {
    for (int i = 0; i < widget.presenters.length; i++) {
      final presenter = widget.presenters[i];
      final progressable = presenter.progressable(s);
      final lastProgressable = lastProgressables[i];

      if (progressable.success != lastProgressable.success && progressable.success) {
        WidgetsBinding.instance.addPostFrameCallback((timeStamp) {
          // The screen may be gone by the next frame (onSuccess often pops it).
          if (mounted) presenter.onSuccess?.call();
        });
      }

      // hasError rather than `error != null`, so `Progressable.error(null)` is reported too.
      if (progressable.hasError && progressable != lastProgressable) {
        final shouldIgnore = presenter.shouldIgnoreMessage?.call(progressable.error) ?? false;
        presenter.onError?.call(progressable.error);

        if (!shouldIgnore) {
          final message = presenter.errorToMessage?.call(progressable.error);
          ExceptionHandler().onError?.call(progressable.error, message);
        }
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return widget.child;
  }
}

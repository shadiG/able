import 'package:able/src/fetchable/export.dart';
import 'package:able/src/utils/able_cubit.dart';
import 'package:able/src/widgets/common.dart';
import 'package:able/src/widgets/fetchable_widget.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

/// Renders one `Fetchable` field of the nearest cubit [C], rebuilding only
/// when that field changes.
///
/// Shorthand for a `BlocSelector` wrapped around a [FetchableWidget]:
///
/// ```dart
/// FetchableSelector<CountryDetailViewCubit, CountryDetailViewState, Country>(
///   select: (state) => state.countryF,
///   buildSuccess: (context, country) => Text(country.name),
/// )
/// ```
class FetchableSelector<C extends AbleCubit<S>, S, D> extends StatelessWidget {
  const FetchableSelector({
    required this.select,
    required this.buildSuccess,
    this.buildError,
    this.buildBusy,
    this.treatIdleAsBusy = true,
    this.showLatestDataWhileBusy = true,
    this.cubit,
    super.key,
  });

  /// Picks the field to render from the cubit's state.
  final Fetchable<D> Function(S state) select;
  final BuildSuccess<D> buildSuccess;
  final BuildError? buildError;
  final BuildBusy? buildBusy;
  final bool treatIdleAsBusy;
  final bool showLatestDataWhileBusy;

  /// The cubit to read; defaults to the nearest [C] above this widget.
  final C? cubit;

  @override
  Widget build(BuildContext context) => BlocSelector<C, S, Fetchable<D>>(
        bloc: cubit,
        selector: select,
        builder: (context, fetchable) => FetchableWidget<D>(
          fetchable: fetchable,
          buildSuccess: buildSuccess,
          buildError: buildError,
          buildBusy: buildBusy,
          treatIdleAsBusy: treatIdleAsBusy,
          showLatestDataWhileBusy: showLatestDataWhileBusy,
        ),
      );
}

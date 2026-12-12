import { Fragment, useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { Fetchable, PagedList, Progressable } from '@shadig/able-core';
import { useAbleUI } from './ui.js';

export interface FetchableViewProps<D> {
  fetchable: Fetchable<D>;
  /** Renders the data. `refreshing` is true when it is kept data shown while reloading. */
  children: (data: D, info: { refreshing: boolean; error: unknown }) => ReactNode;
  idle?: () => ReactNode;
  loading?: () => ReactNode;
  error?: (error: unknown, retry?: () => void) => ReactNode;
  /** Offered to the error renderer as a retry action. */
  onRetry?: () => void;
  /** Render kept data while busy or on error instead of the loading/error UI. Default true (ADR-007). */
  showLatestData?: boolean;
}

/** Renders a Fetchable: loading, error, idle or the data. */
export function FetchableView<D>(props: FetchableViewProps<D>): ReactNode {
  const ui = useAbleUI();
  const { fetchable: f, showLatestData = true } = props;
  if (f.success) return props.children(f.data, { refreshing: false, error: undefined });
  if (showLatestData && f.hasLatestData) {
    return props.children(f.latestData, { refreshing: f.busy, error: f.hasError ? f.error : undefined });
  }
  if (f.busy) return (props.loading ?? ui.renderLoading)();
  if (f.hasError) return (props.error ?? ui.renderError)(f.error, props.onRetry);
  return props.idle ? props.idle() : null;
}

export interface FetchableListViewProps<T> extends Omit<FetchableViewProps<readonly T[]>, 'children'> {
  renderItem: (item: T, index: number) => ReactNode;
  /** A stable key per item. */
  itemKey: (item: T, index: number) => string | number;
  empty?: () => ReactNode;
  /** Wraps the rendered items, e.g. in a `<ul>`. Default: no wrapper. */
  container?: (items: ReactNode) => ReactNode;
}

/** Renders a `Fetchable` of a list, with an empty state. */
export function FetchableListView<T>(props: FetchableListViewProps<T>): ReactNode {
  const { renderItem, itemKey, empty, container, ...rest } = props;
  return (
    <FetchableView {...rest}>
      {(items) => {
        if (items.length === 0) return empty ? empty() : null;
        const nodes = items.map((item, i) => <Fragment key={itemKey(item, i)}>{renderItem(item, i)}</Fragment>);
        return container ? container(nodes) : <>{nodes}</>;
      }}
    </FetchableView>
  );
}

export interface PagedListViewProps<T> extends Omit<FetchableListViewProps<T>, 'fetchable' | 'showLatestData'> {
  fetchable: Fetchable<PagedList<T>>;
  /** Loads the next page. Called by the footer button and, when `autoLoad`, as the end scrolls into view. */
  onLoadMore: () => void;
  /** Load the next page when the footer becomes visible (IntersectionObserver). Default true. */
  autoLoad?: boolean;
  loadMoreLabel?: ReactNode;
}

/**
 * Renders a paged list. The items stay while the next page loads (footer
 * spinner) or fails (footer error with retry).
 */
export function PagedListView<T>(props: PagedListViewProps<T>): ReactNode {
  const ui = useAbleUI();
  const { fetchable: f, onLoadMore, autoLoad = true, loadMoreLabel = 'Load more', ...rest } = props;
  const footer = useRef<HTMLDivElement | null>(null);
  const page = f.latestDataOrNull;
  const canLoad = page !== null && page.hasMore && !f.busy && !f.hasError;
  const loadMore = useRef(onLoadMore);
  loadMore.current = onLoadMore;

  useEffect(() => {
    const el = footer.current;
    if (!autoLoad || !canLoad || !el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) loadMore.current();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [autoLoad, canLoad]);

  return (
    <>
      <FetchableListView<T> {...rest} fetchable={f.mapSuccess((p) => p.items)} showLatestData />
      {page !== null && (
        <div ref={footer} data-able-footer="">
          {f.busy
            ? (props.loading ?? ui.renderLoading)()
            : f.hasError
              ? (props.error ?? ui.renderError)(f.error, onLoadMore)
              : page.hasMore
                ? (
                    <button type="button" onClick={onLoadMore}>
                      {loadMoreLabel}
                    </button>
                  )
                : null}
        </div>
      )}
    </>
  );
}

export interface ProgressableButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  progressable: Progressable;
  /** Shown instead of the children while busy. Default: the children. */
  busyContent?: ReactNode;
}

/**
 * A button that is disabled and marked `aria-busy` while its action runs, so
 * the action cannot be started twice.
 */
export function ProgressableButton(props: ProgressableButtonProps): ReactNode {
  const { progressable: p, busyContent, disabled, children, type = 'button', ...rest } = props;
  return (
    <button {...rest} type={type} disabled={disabled || p.busy} aria-busy={p.busy || undefined}>
      {p.busy && busyContent !== undefined ? busyContent : children}
    </button>
  );
}

/**
 * Runs `onSuccess` / `onError` once when a Progressable settles: close a
 * dialog after saving, show a toast on failure. Not called for the value it
 * had when the component mounted.
 */
export function useProgressableResult(
  p: Progressable,
  handlers: { onSuccess?: () => void; onError?: (error: unknown) => void },
): void {
  const previous = useRef(p);
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => {
    const before = previous.current;
    previous.current = p;
    if (before.equals(p)) return;
    if (p.success) latest.current.onSuccess?.();
    else if (p.hasError) latest.current.onError?.(p.error);
  }, [p]);
}

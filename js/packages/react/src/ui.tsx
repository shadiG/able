import { createContext, useContext, type ReactNode } from 'react';

export interface AbleUI {
  /** Rendered while busy with nothing to show. */
  renderLoading: () => ReactNode;
  /**
   * Rendered on error. The default shows a generic message, never
   * `error.message`: error text can carry server internals, so showing it is
   * an explicit choice.
   */
  renderError: (error: unknown, retry?: () => void) => ReactNode;
}

const defaultUI: AbleUI = {
  renderLoading: () => (
    <span role="status" aria-live="polite">
      Loading…
    </span>
  ),
  renderError: (_error, retry) => (
    <span role="alert">
      Something went wrong.
      {retry ? (
        <>
          {' '}
          <button type="button" onClick={retry}>
            Retry
          </button>
        </>
      ) : null}
    </span>
  ),
};

const AbleUIContext = createContext<AbleUI>(defaultUI);

/** Sets the loading and error rendering for every Able component below it (Dart's `Able.initialize` widgets). */
export function AbleUIProvider(props: Partial<AbleUI> & { children?: ReactNode }) {
  const parent = useContext(AbleUIContext);
  const value: AbleUI = {
    renderLoading: props.renderLoading ?? parent.renderLoading,
    renderError: props.renderError ?? parent.renderError,
  };
  return <AbleUIContext.Provider value={value}>{props.children}</AbleUIContext.Provider>;
}

export function useAbleUI(): AbleUI {
  return useContext(AbleUIContext);
}

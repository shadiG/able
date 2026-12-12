import type { AbleStore } from './store.js';

export type AbleType = 'fetchable' | 'progressable';

export interface ErrorInfo {
  /** The store whose execution failed. */
  store: AbleStore<any>;
  type: AbleType;
}

export type UnexpectedErrorHandler = (error: unknown, info: ErrorInfo) => void;

/** Watches every store, for logging, analytics or devtools. Implement only the hooks you need. */
export interface AbleObserver {
  /** A store's state changed. Not called when nothing changed. */
  onRebuild?(store: AbleStore<any>, previous: unknown, next: unknown): void;
  /** An execution failed. `expected` is true when its `isExpectedError` matched. */
  onError?(store: AbleStore<any>, error: unknown, info: { type: AbleType; expected: boolean }): void;
}

/**
 * What a store does when its state breaks the Able state rule (a field that
 * is not a Fetchable or Progressable, a getter, a wrong suffix).
 * `throw` (default) fails fast; `warn` logs with `console.error`.
 */
export type ValidationMode = 'throw' | 'warn';

export interface AbleConfig {
  onUnexpectedError?: UnexpectedErrorHandler;
  observer?: AbleObserver;
  validation?: ValidationMode;
}

const handlers = new Set<UnexpectedErrorHandler>();
let observer: AbleObserver | undefined;
let validation: ValidationMode = 'throw';
let configured = false;

/** Global configuration, the counterpart of Dart's `Able.initialize`. */
export const Able = {
  /**
   * Configures Able once, at startup. A second call is ignored with a
   * warning, so a library cannot silently replace the app's handlers; call
   * {@link Able.reset} first in tests.
   */
  configure(config: AbleConfig): void {
    if (configured) {
      console.warn('Able.configure() was called more than once. The first configuration is kept.');
      return;
    }
    configured = true;
    if (config.onUnexpectedError) handlers.add(config.onUnexpectedError);
    if (config.observer) observer = config.observer;
    if (config.validation) validation = config.validation;
  },

  /** Adds a handler for unexpected errors. Returns a function that removes it. */
  onUnexpectedError(handler: UnexpectedErrorHandler): () => void {
    handlers.add(handler);
    return () => handlers.delete(handler);
  },

  get observer(): AbleObserver | undefined {
    return observer;
  },

  set observer(value: AbleObserver | undefined) {
    observer = value;
  },

  get validation(): ValidationMode {
    return validation;
  },

  /** Forgets the configuration, observer and handlers. For tests. */
  reset(): void {
    handlers.clear();
    observer = undefined;
    validation = 'throw';
    configured = false;
  },
};

/**
 * Reports an unexpected error to every handler, or to `console.error` when
 * there is none, so an error is never swallowed. A handler that throws does
 * not stop the others.
 */
export function reportUnexpectedError(error: unknown, info: ErrorInfo): void {
  if (handlers.size === 0) {
    console.error('[able] Unexpected error in', info.store.constructor.name, error);
    return;
  }
  for (const handler of [...handlers]) {
    try {
      handler(error, info);
    } catch (handlerError) {
      console.error('[able] onUnexpectedError handler threw', handlerError);
    }
  }
}

/** Calls an observer hook, never letting it break the store. */
export function notifyObserver(call: (o: AbleObserver) => void): void {
  if (!observer) return;
  try {
    call(observer);
  } catch (e) {
    console.error('[able] AbleObserver threw', e);
  }
}

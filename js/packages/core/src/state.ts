/**
 * The four states every Fetchable and Progressable is in. Same names and
 * meaning as the Dart `AbleState` enum.
 */
export const AbleState = {
  idle: 'idle',
  busy: 'busy',
  success: 'success',
  error: 'error',
} as const;

export type AbleState = (typeof AbleState)[keyof typeof AbleState];

const precedence: Record<AbleState, number> = { error: 3, idle: 2, busy: 1, success: 0 };

/**
 * Combines states. Precedence: error, then idle, then busy; success only when
 * every input is success. An error shows as soon as any input fails
 * (ADR-006). An empty list combines to success.
 */
export function combineStates(...states: readonly AbleState[]): AbleState {
  let result: AbleState = AbleState.success;
  for (const s of states) {
    if (precedence[s] > precedence[result]) result = s;
  }
  return result;
}

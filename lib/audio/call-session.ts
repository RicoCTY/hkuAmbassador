/** Hang up a live listening call after this much uninterrupted waiting. */
export const CALL_SILENCE_MS = 30_000;

export type CallSilence = {
  /** Start a fresh hang-up countdown. Replaces any countdown already running. */
  arm: () => void;
  /** User is speaking, or the guide is answering. The countdown does not advance. */
  pause: () => void;
  /** True while a hang-up countdown is running. */
  isArmed: () => boolean;
  /** Cancel without hanging up. */
  clear: () => void;
};

/**
 * Phone-call silence timer. Time while the user or the guide is talking is paused,
 * and each return to "waiting for the user" starts a full countdown.
 */
export function createCallSilence(onHangup: () => void, timeoutMs = CALL_SILENCE_MS): CallSilence {
  let timer: ReturnType<typeof setTimeout> | null = null;

  const pause = () => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  };

  return {
    pause,
    clear: pause,
    isArmed: () => timer !== null,
    arm() {
      pause();
      timer = setTimeout(() => {
        timer = null;
        onHangup();
      }, timeoutMs);
    },
  };
}

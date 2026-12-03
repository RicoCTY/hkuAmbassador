import { afterEach, describe, expect, it, vi } from "vitest";
import { CALL_SILENCE_MS, createCallSilence } from "@/lib/audio/call-session";

describe("call silence timer", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("hangs up only after a full 30 seconds of waiting", () => {
    vi.useFakeTimers();
    const hangup = vi.fn();
    const silence = createCallSilence(hangup);

    silence.arm();
    vi.advanceTimersByTime(CALL_SILENCE_MS - 1);
    expect(hangup).not.toHaveBeenCalled();
    expect(silence.isArmed()).toBe(true);

    vi.advanceTimersByTime(1);
    expect(hangup).toHaveBeenCalledOnce();
    expect(silence.isArmed()).toBe(false);
  });

  it("does not hang up while the countdown is paused, then waits a fresh 30 seconds", () => {
    vi.useFakeTimers();
    const hangup = vi.fn();
    const silence = createCallSilence(hangup);

    silence.arm();
    vi.advanceTimersByTime(20_000);
    silence.pause();
    vi.advanceTimersByTime(60_000);
    expect(hangup).not.toHaveBeenCalled();
    expect(silence.isArmed()).toBe(false);

    silence.arm();
    vi.advanceTimersByTime(20_000);
    expect(hangup).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_000);
    expect(hangup).toHaveBeenCalledOnce();
  });

  it("clear cancels the hang-up", () => {
    vi.useFakeTimers();
    const hangup = vi.fn();
    const silence = createCallSilence(hangup);

    silence.arm();
    silence.clear();
    vi.advanceTimersByTime(CALL_SILENCE_MS);
    expect(hangup).not.toHaveBeenCalled();
  });
});
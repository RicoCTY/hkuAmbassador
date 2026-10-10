"use client";

type EventName = "mic_turn_started" | "vision_used" | "answer_completed";

export function track(event: EventName, properties: Record<string, string | number | boolean>) {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key || typeof window === "undefined") return;
  void import("posthog-js")
    .then(({ default: posthog }) => {
      posthog.capture(event, properties);
    })
    .catch(() => undefined);
}

"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

export function useLiveKit(enabled: boolean) {
  const [status, setStatus] = useState<"off" | "connecting" | "connected" | "waiting">("off");

  useEffect(() => {
    if (!enabled) {
      setStatus("off");
      return;
    }

    let disconnect: () => void = () => undefined;
    let cancelled = false;
    setStatus("connecting");

    void (async () => {
      const response = await fetch("/api/livekit/token", { method: "POST" });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        toast.error(body?.error || "LiveKit is not configured.");
        setStatus("off");
        return;
      }
      const { token, url } = (await response.json()) as { token: string; url: string };
      const { Room, RoomEvent } = await import("livekit-client");
      const next = new Room();
      await next.connect(url, token);
      await next.localParticipant.setMicrophoneEnabled(true);
      if (cancelled) {
        next.disconnect();
        return;
      }
      disconnect = () => {
        void next.disconnect();
      };
      const mark = () => setStatus(next.remoteParticipants.size > 0 ? "connected" : "waiting");
      mark();
      next.on(RoomEvent.ParticipantConnected, mark);
      next.on(RoomEvent.ParticipantDisconnected, mark);
      next.on(RoomEvent.TrackSubscribed, () => mark());
    })().catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : "LiveKit could not connect.");
      setStatus("off");
    });

    return () => {
      cancelled = true;
      disconnect();
    };
  }, [enabled]);

  return status;
}

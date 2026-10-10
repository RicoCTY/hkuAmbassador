import { AccessToken } from "livekit-server-sdk";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST() {
  const url = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!url || !apiKey || !apiSecret) {
    return NextResponse.json(
      { error: "LiveKit is not configured. The turn-based microphone stays available." },
      { status: 503 },
    );
  }

  const session = await auth().catch(() => null);
  const identity = session?.user?.email || `visitor-${crypto.randomUUID()}`;
  const token = new AccessToken(apiKey, apiSecret, { identity, ttl: "10m" });
  token.addGrant({
    roomJoin: true,
    room: "hku-campus",
    canPublish: true,
    canSubscribe: true,
  });

  return NextResponse.json({ token: await token.toJwt(), url, room: "hku-campus" });
}

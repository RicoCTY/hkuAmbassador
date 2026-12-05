import { NextResponse } from "next/server";
import { logEvent, requestIdFrom, scrubPii } from "@/lib/observability";
import { recordInteractionFeedback } from "@/lib/rag/store";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { feedbackRequestSchema } from "@/lib/settings/schema";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const requestId = requestIdFrom(request);
  const limit = await checkRateLimit(`feedback:${clientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many feedback submissions." }, { status: 429 });
  }

  const parsed = feedbackRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid feedback payload." }, { status: 400 });
  }

  const { interactionId, vote, note, routeTier, language, queryText, replyText } = parsed.data;
  const result = await recordInteractionFeedback({
    interactionId,
    vote,
    note: note ? scrubPii(note) : undefined,
    fallback:
      routeTier && language && queryText && replyText
        ? {
            routeTier,
            language,
            queryText: scrubPii(queryText),
            replyText,
          }
        : undefined,
  });

  logEvent("info", "feedback.recorded", { requestId, interactionId, vote, persisted: result.ok });
  return NextResponse.json({ ok: true, persisted: result.ok });
}

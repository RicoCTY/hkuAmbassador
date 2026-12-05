import { NextResponse } from "next/server";
import { isAllowedAdminUser } from "@/lib/auth";
import { logEvent, requestIdFrom } from "@/lib/observability";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const requestId = requestIdFrom(request);
  const ip = clientIp(request);
  const limit = await checkRateLimit(`login:${ip}`, 10, 15 * 60_000);
  if (!limit.allowed) {
    logEvent("warn", "auth.login.rate_limited", { requestId, ip });
    return NextResponse.json(
      { error: "Too many sign-in attempts. Please wait a few minutes." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase Auth is not configured." }, { status: 503 });
  }

  const body = (await request.json().catch(() => null)) as { email?: string; password?: string } | null;
  const email = body?.email?.trim() ?? "";
  const password = body?.password ?? "";
  if (!email || !password) {
    return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
  }

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    logEvent("warn", "auth.login.failed", { requestId, ip });
    return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  }

  if (!(await isAllowedAdminUser(data.user))) {
    await supabase.auth.signOut();
    logEvent("warn", "auth.login.forbidden", { requestId, ip });
    return NextResponse.json({ error: "This account is not authorized in Supabase admin_users." }, { status: 403 });
  }

  logEvent("info", "auth.login.succeeded", { requestId });
  return NextResponse.json({ ok: true });
}

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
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
    return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  }

  const allow = process.env.ADMIN_EMAIL?.trim();
  if (allow && data.user.email?.toLowerCase() !== allow.toLowerCase()) {
    await supabase.auth.signOut();
    return NextResponse.json({ error: "This account cannot edit the campus guide." }, { status: 403 });
  }

  return NextResponse.json({ ok: true });
}

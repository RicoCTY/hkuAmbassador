import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

function isAllowedAdmin(email: string | undefined) {
  if (!email) return false;
  const allow = process.env.ADMIN_EMAIL?.trim();
  if (!allow) return true;
  return email.toLowerCase() === allow.toLowerCase();
}

export async function currentAdmin() {
  const supabase = await createClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!isAllowedAdmin(user?.email)) return null;
  return user;
}

export async function requireAdmin() {
  if (!(await currentAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return null;
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { currentAdmin, invalidateAdminCache, type AdminUserRecord } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/rag/store";

export const runtime = "nodejs";

const addAdminSchema = z.object({
  email: z.string().email().max(200),
  role: z.enum(["owner", "admin", "editor"]).default("admin"),
});

export async function GET() {
  const me = await currentAdmin();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

  const { data, error } = await admin
    .from("admin_users")
    .select("id,user_id,email,role,created_at")
    .order("created_at", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 503 });
  return NextResponse.json({
    admins: (data ?? []) as AdminUserRecord[],
    currentEmail: me.email ?? null,
  });
}

export async function POST(request: Request) {
  const me = await currentAdmin();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (me.adminRole === "editor") {
    return NextResponse.json({ error: "Only owners and admins can manage staff." }, { status: 403 });
  }

  const parsed = addAdminSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a valid staff email and role." }, { status: 400 });
  }

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

  const email = parsed.data.email.trim().toLowerCase();
  const role = parsed.data.role === "owner" && me.adminRole !== "owner" ? "admin" : parsed.data.role;

  // Use the Supabase RPC so both public.admin_users and auth.users.raw_app_meta_data stay in sync.
  const { error } = await admin.rpc("grant_admin_by_email", {
    p_email: email,
    p_role: role,
  });

  if (error) return NextResponse.json({ error: error.message }, { status: 503 });
  invalidateAdminCache();
  return NextResponse.json({ ok: true, email, role });
}

export async function DELETE(request: Request) {
  const me = await currentAdmin();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (me.adminRole === "editor") {
    return NextResponse.json({ error: "Only owners and admins can remove staff." }, { status: 403 });
  }

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing staff id." }, { status: 400 });

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

  const { data: allRows, error: listErr } = await admin.from("admin_users").select("id,user_id,email,role");
  if (listErr) return NextResponse.json({ error: listErr.message }, { status: 503 });
  const rows = (allRows ?? []) as { id: string; user_id: string | null; email: string; role: string }[];
  const target = rows.find((row) => row.id === id);
  if (!target) return NextResponse.json({ error: "Staff member not found." }, { status: 404 });

  if (target.email.toLowerCase() === me.email?.toLowerCase()) {
    return NextResponse.json({ error: "You cannot remove your own admin access." }, { status: 400 });
  }
  if (rows.length <= 1) {
    return NextResponse.json({ error: "Cannot remove the last remaining admin." }, { status: 400 });
  }

  if (target.user_id) {
    const { data: authUser } = await admin.auth.admin.getUserById(target.user_id).catch(() => ({ data: null }));
    if (authUser?.user) {
      const nextMeta = { ...(authUser.user.app_metadata ?? {}) };
      delete nextMeta.role;
      await admin.auth.admin.updateUserById(target.user_id, { app_metadata: nextMeta }).catch(() => undefined);
    }
  }

  const { error } = await admin.from("admin_users").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 503 });
  invalidateAdminCache();
  return NextResponse.json({ ok: true });
}

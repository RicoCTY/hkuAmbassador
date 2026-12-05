import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "@/lib/rag/store";
import { createClient } from "@/lib/supabase/server";

export type AdminRole = "owner" | "admin" | "editor";

export type AdminUserRecord = {
  id: string;
  user_id: string | null;
  email: string;
  role: AdminRole;
  created_at: string;
};

const VALID_ROLES = new Set<string>(["owner", "admin", "editor"]);
const CACHE_TTL_MS = 30_000;
const MAX_ADMIN_CACHE_ENTRIES = 200;
const adminLookupCache = new Map<string, { role: AdminRole | null; expiresAt: number }>();

function cacheAdminLookup(key: string, role: AdminRole | null, now: number) {
  if (adminLookupCache.size >= MAX_ADMIN_CACHE_ENTRIES) {
    for (const [k, entry] of adminLookupCache) {
      if (entry.expiresAt <= now) adminLookupCache.delete(k);
    }
    if (adminLookupCache.size >= MAX_ADMIN_CACHE_ENTRIES) {
      const oldest = adminLookupCache.keys().next().value;
      if (oldest) adminLookupCache.delete(oldest);
    }
  }
  adminLookupCache.set(key, { role, expiresAt: now + CACHE_TTL_MS });
}

export function invalidateAdminCache() {
  adminLookupCache.clear();
}

/**
 * Checks JWT/Auth app_metadata claim synchronously (fast path, works offline & in unit tests).
 * Admin authorization is managed exclusively in Supabase (app_metadata.role + public.admin_users).
 */
export function hasAdminRoleClaim(user: Pick<User, "email" | "app_metadata"> | null | undefined): AdminRole | null {
  if (!user?.email) return null;
  const role = user.app_metadata?.role;
  if (typeof role === "string" && VALID_ROLES.has(role)) {
    return role as AdminRole;
  }
  return null;
}

/**
 * Authoritative Supabase RBAC check (fail-closed):
 * 1) Checks Supabase Auth `app_metadata.role` (`owner` | `admin` | `editor`), OR
 * 2) Checks `public.admin_users` table by `user_id` or lowercase `email`.
 */
export async function resolveAdminRole(
  user: Pick<User, "id" | "email" | "app_metadata"> | null | undefined,
): Promise<AdminRole | null> {
  if (!user?.email) return null;

  const claimRole = hasAdminRoleClaim(user);
  if (claimRole) return claimRole;

  const email = user.email.trim().toLowerCase();
  const cacheKey = `${user.id}:${email}`;
  const now = Date.now();
  const cached = adminLookupCache.get(cacheKey);
  if (cached && cached.expiresAt > now) return cached.role;

  const admin = getSupabaseAdmin();
  if (!admin) return null;

  try {
    const { data, error } = await admin
      .from("admin_users")
      .select("id,user_id,role")
      .or(`user_id.eq.${user.id},email.eq.${email}`)
      .limit(1)
      .maybeSingle();

    if (error || !data) {
      cacheAdminLookup(cacheKey, null, now);
      return null;
    }

    const role = VALID_ROLES.has(String(data.role)) ? (data.role as AdminRole) : null;
    // Backfill user_id if this email was pre-authorized before their first login.
    if (role && !data.user_id && user.id) {
      void admin.from("admin_users").update({ user_id: user.id }).eq("id", data.id);
    }

    cacheAdminLookup(cacheKey, role, now);
    return role;
  } catch {
    return null;
  }
}

export async function isAllowedAdminUser(
  user: Pick<User, "id" | "email" | "app_metadata"> | null | undefined,
): Promise<boolean> {
  return (await resolveAdminRole(user)) !== null;
}

export async function currentAdmin() {
  const supabase = await createClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) return null;
  const role = await resolveAdminRole(user);
  if (!role) return null;
  return { ...user, adminRole: role };
}

export async function requireAdmin() {
  if (!(await currentAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return null;
}

import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { SupabaseAdapter } from "@auth/supabase-adapter";
import { createClient } from "@supabase/supabase-js";

const supabaseAdapter =
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
    ? SupabaseAdapter({
        url: process.env.SUPABASE_URL,
        secret: process.env.SUPABASE_SERVICE_ROLE_KEY,
      })
    : undefined;

const authSecret = process.env.AUTH_SECRET?.trim() || (process.env.NODE_ENV === "production" ? undefined : "dev-hku-ambassador-auth-secret");

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  secret: authSecret,
  session: { strategy: "jwt" },
  adapter: supabaseAdapter,
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      authorize: async (credentials) => {
        const email = String(credentials?.email ?? "");
        const password = String(credentials?.password ?? "");
        if (!email || !password) return null;

        if (process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY) {
          const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY);
          const { data, error } = await supabase.auth.signInWithPassword({ email, password });
          if (!error && data.user) {
            return { id: data.user.id, email: data.user.email, name: data.user.email ?? "Admin" };
          }
        }

        if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD && email === process.env.ADMIN_EMAIL && password === process.env.ADMIN_PASSWORD) {
          return { id: "local-admin", email, name: "Campus admin" };
        }

        return null;
      },
    }),
  ],
});

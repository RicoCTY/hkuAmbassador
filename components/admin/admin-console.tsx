"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, ArrowUpRight, AudioLines, Check, CheckCircle2, Database, FileText, LogOut, Menu, MessageSquareText, Plus, RefreshCw, ShieldCheck, Sparkles, ThumbsUp, Trash2, Upload, UserRound, X } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { VoicesScreen } from "@/components/voices/voices-screen";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import type { AdminRole, AdminUserRecord } from "@/lib/auth";
import type { CampusFaq } from "@/lib/rag/faq-utils";
import type { FaqCandidateRecord, Live2DModelRecord, UsageStats } from "@/lib/rag/store";

type DocumentRow = { sourceUrl: string; title: string; chunks: number; bundled: boolean };

type ProviderStatusResponse = {
  deepseek: boolean;
  fishAudio: boolean;
  supabase: boolean;
  embeddingReady: boolean;
  embeddingModel: string;
  distributedRateLimit: boolean;
  chatProvider: string;
  chatModel: string;
  chatReady: boolean;
  searchReady: boolean;
  searchMode: "hybrid_rrf" | "lexical_bm25";
  speechProvider: string;
  speechModel: string;
  speechReady: boolean;
};

type DeleteRequest = {
  title: string;
  description: string;
  run: () => Promise<void>;
};

const answerKinds: { value: CampusFaq["category"]; label: string }[] = [
  { value: "faq", label: "Quick answer" },
  { value: "poi", label: "Place" },
  { value: "hours", label: "Opening hours" },
  { value: "directions", label: "Directions" },
  { value: "event", label: "Event" },
];

const expressions: { value: CampusFaq["emotion"]; label: string }[] = [
  { value: "happy", label: "Happy" },
  { value: "pointing", label: "Pointing" },
  { value: "welcome", label: "Welcoming" },
  { value: "thinking", label: "Thinking" },
];

const textLanguages = [
  { value: "en" as const, label: "English" },
  { value: "zh-HK" as const, label: "Cantonese / Traditional Chinese" },
  { value: "zh-CN" as const, label: "Mandarin / Simplified Chinese" },
];

const sections = [
  { id: "overview", label: "Status", detail: "How the guide is doing", icon: Activity },
  { id: "candidates", label: "Review queue", detail: "Promote good replies to Layer 1", icon: Sparkles },
  { id: "faqs", label: "Saved answers", detail: "Replies said right away", icon: MessageSquareText },
  { id: "knowledge", label: "Documents", detail: "Notes the guide can search", icon: FileText },
  { id: "models", label: "Character", detail: "Who visitors see", icon: UserRound },
  { id: "voices", label: "Voices", detail: "Hear the recordings", icon: AudioLines },
  { id: "admins", label: "Staff", detail: "Who can manage the guide", icon: ShieldCheck },
] as const;

type SectionId = (typeof sections)[number]["id"];

const pageIntro: Record<SectionId, string> = {
  overview: "Live telemetry, feedback scores, and subsystem readiness across Layer 1, semantic cache, and Hybrid RAG.",
  candidates: "Recurring or upvoted Layer 2 answers verified against campus notes. Approve with one click to promote into Layer 1 with embeddings and voice.",
  faqs: "Short answers the guide says immediately, without using the AI. Write each one in English, Cantonese, and Mandarin.",
  knowledge: "Paste longer campus notes. The guide searches these when none of the saved answers fit.",
  models: "Upload a Live2D .zip. The character marked Showing now is the one visitors see.",
  voices: "Each saved answer has a recording in English, Cantonese, and Mandarin. Press Play to listen.",
  admins: "Managed in Supabase (admin_users + Auth role claims). Add or revoke staff access without touching .env or redeploying.",
};

const panel = "overflow-hidden rounded-2xl border-black/[0.06] bg-white shadow-[0_8px_24px_rgba(16,32,24,0.05)]";

function kindLabel(value: string) {
  return answerKinds.find((item) => item.value === value)?.label ?? value;
}

function HkuLogo({ className }: { className?: string }) {
  return (
    <Image
      src="/hku-logo.png"
      alt="The University of Hong Kong"
      width={804}
      height={168}
      priority
      unoptimized
      className={cn("h-9 w-auto max-w-full object-contain", className)}
    />
  );
}

function NavLinks({ section, onChange }: { section: SectionId; onChange: (id: SectionId) => void }) {
  return (
    <nav className="grid gap-1" aria-label="Admin sections">
      {sections.map((item) => {
        const active = section === item.id;
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            aria-current={active ? "page" : undefined}
            onClick={() => onChange(item.id)}
            className={cn(
              "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors",
              active ? "bg-[#e7f0eb] text-[#0e3d2c]" : "text-[#3d4a43] hover:bg-[#f4f6f5]",
            )}
          >
            <Icon className={cn("size-4 shrink-0", active ? "text-primary" : "text-[#5c6b63]")} />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{item.label}</span>
              <span className={cn("block truncate text-xs leading-4", active ? "text-[#3d5c4c]" : "text-muted-foreground")}>
                {item.detail}
              </span>
            </span>
          </button>
        );
      })}
    </nav>
  );
}

function SideFooter({ onSignOut }: { onSignOut: () => void }) {
  return (
    <div className="grid gap-1 border-t border-black/[0.06] p-3">
      <Link
        href="/"
        className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-[#3d4a43] transition-colors hover:bg-[#f4f6f5]"
      >
        <ArrowUpRight className="size-4 text-[#5c6b63]" />
        Open the guide
      </Link>
      <button
        type="button"
        onClick={onSignOut}
        className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[#3d4a43] transition-colors hover:bg-[#f4f6f5]"
      >
        <LogOut className="size-4 text-[#5c6b63]" />
        Sign out
      </button>
    </div>
  );
}

function Field({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {hint ? <p className="text-xs leading-5 text-muted-foreground">{hint}</p> : null}
      {children}
    </div>
  );
}

function ConnectionRow({
  name,
  detail,
  ready,
  loading,
}: {
  name: string;
  detail: string;
  ready: boolean | undefined;
  loading: boolean;
}) {
  const working = ready === true;
  const label = loading || ready === undefined ? "Checking…" : working ? "Working" : "Needs setup";
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/70 py-3 last:border-0 last:pb-0">
      <div className="grid gap-0.5">
        <p className="font-medium">{name}</p>
        <p className="text-xs leading-5 text-muted-foreground">{detail}</p>
      </div>
      <Badge variant={working ? "default" : "secondary"}>{label}</Badge>
    </div>
  );
}

export function AdminConsole({ signedIn, locale }: { signedIn: boolean; locale: string }) {
  const client = useQueryClient();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [title, setTitle] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [markdown, setMarkdown] = useState("");
  const [docLocale, setDocLocale] = useState<"en" | "zh-HK" | "zh-CN">("en");

  const [faqOpen, setFaqOpen] = useState(false);
  const [faqSlug, setFaqSlug] = useState("");
  const [faqCategory, setFaqCategory] = useState<CampusFaq["category"]>("faq");
  const [faqAliases, setFaqAliases] = useState("");
  const [qEn, setQEn] = useState("");
  const [qHk, setQHk] = useState("");
  const [qCn, setQCn] = useState("");
  const [aEn, setAEn] = useState("");
  const [aHk, setAHk] = useState("");
  const [aCn, setACn] = useState("");
  const [faqEmotion, setFaqEmotion] = useState<CampusFaq["emotion"]>("happy");

  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [section, setSection] = useState<SectionId>("overview");
  const [menuOpen, setMenuOpen] = useState(false);
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [newAdminRole, setNewAdminRole] = useState<AdminRole>("admin");

  function signOut() {
    void fetch("/api/auth/logout", { method: "POST" }).then(() => {
      window.location.assign(`/${locale}/admin`);
    });
  }

  function chooseSection(id: SectionId) {
    setSection(id);
    setMenuOpen(false);
  }

  const providers = useQuery({
    queryKey: ["providers"],
    enabled: signedIn,
    queryFn: async () => (await fetch("/api/providers")).json() as Promise<ProviderStatusResponse>,
  });

  const stats = useQuery({
    queryKey: ["admin-stats"],
    enabled: signedIn,
    queryFn: async () => {
      const res = await fetch("/api/admin/stats");
      if (!res.ok) throw new Error("Could not load usage numbers.");
      return (await res.json()) as UsageStats;
    },
  });

  const documents = useQuery({
    queryKey: ["documents"],
    enabled: signedIn,
    queryFn: async () => {
      const response = await fetch("/api/ingest");
      if (!response.ok) throw new Error("Unauthorized");
      return (await response.json()) as { documents: DocumentRow[] };
    },
  });

  const faqs = useQuery({
    queryKey: ["admin-faqs"],
    enabled: signedIn,
    queryFn: async () => {
      const res = await fetch("/api/admin/faqs");
      if (!res.ok) throw new Error("Could not load saved answers.");
      return (await res.json()) as { faqs: CampusFaq[] };
    },
  });

  const models = useQuery({
    queryKey: ["admin-models"],
    enabled: signedIn,
    queryFn: async () => {
      const res = await fetch("/api/admin/models");
      if (!res.ok) throw new Error("Could not load characters.");
      return (await res.json()) as { models: Live2DModelRecord[] };
    },
  });

  const candidates = useQuery({
    queryKey: ["admin-candidates"],
    enabled: signedIn,
    queryFn: async () => {
      const res = await fetch("/api/admin/candidates?status=pending");
      if (!res.ok) throw new Error("Could not load suggested answers.");
      return (await res.json()) as { candidates: FaqCandidateRecord[] };
    },
  });

  const staff = useQuery({
    queryKey: ["admin-staff"],
    enabled: signedIn,
    queryFn: async () => {
      const res = await fetch("/api/admin/admins");
      if (!res.ok) throw new Error("Could not load staff roles.");
      return (await res.json()) as { admins: AdminUserRecord[]; currentEmail: string | null };
    },
  });

  const addStaff = useMutation({
    mutationFn: async (payload: { email: string; role: AdminRole }) => {
      const res = await fetch("/api/admin/admins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(json.error || "Could not grant staff access.");
      return json;
    },
    onSuccess: () => {
      toast.success("Staff role saved in Supabase.");
      setNewAdminEmail("");
      void client.invalidateQueries({ queryKey: ["admin-staff"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const scanCandidates = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/admin/candidates", { method: "POST" });
      const json = (await res.json()) as { ok?: boolean; scanned?: number; created?: number; error?: string };
      if (!res.ok) throw new Error(json.error || "Could not scan recent chats.");
      return json;
    },
    onSuccess: (data) => {
      toast.success(`Scanned ${data.scanned ?? 0} chats · ${data.created ?? 0} new Layer 1 suggestions ready.`);
      void client.invalidateQueries({ queryKey: ["admin-candidates"] });
      void client.invalidateQueries({ queryKey: ["admin-stats"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const reviewCandidate = useMutation({
    mutationFn: async (payload: {
      id: string;
      action: "approve" | "merge_alias" | "reject";
      targetFaqSlug?: string;
    }) => {
      const res = await fetch("/api/admin/candidates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { ok?: boolean; status?: string; audioGenerated?: boolean; error?: string };
      if (!res.ok) throw new Error(json.error || "Review action failed.");
      return json;
    },
    onSuccess: (data) => {
      if (data.status === "approved") {
        toast.success(
          data.audioGenerated
            ? "Promoted to Layer 1 with voice recordings!"
            : "Promoted to Layer 1 saved answers!",
        );
      } else if (data.status === "merged_alias") {
        toast.success("Added new phrasings to existing Layer 1 FAQ!");
      } else {
        toast.success("Suggestion dismissed.");
      }
      void client.invalidateQueries({ queryKey: ["admin-candidates"] });
      void client.invalidateQueries({ queryKey: ["admin-faqs"] });
      void client.invalidateQueries({ queryKey: ["admin-stats"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const ingest = useMutation({
    mutationFn: async (body: unknown) => {
      const response = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(json.error || "Could not save that document.");
      return json;
    },
    onSuccess: (_data, variables) => {
      const bundled = Boolean(variables && typeof variables === "object" && "bundled" in variables && variables.bundled);
      toast.success(bundled ? "Built-in notes are ready to search." : "Document saved. The guide can search it now.");
      if (!bundled) {
        setTitle("");
        setSourceUrl("");
        setMarkdown("");
      }
      void client.invalidateQueries({ queryKey: ["documents"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const saveFaq = useMutation({
    mutationFn: async (body: unknown) => {
      const res = await fetch("/api/admin/faqs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not save that answer.");
      return json;
    },
    onSuccess: (_data, variables) => {
      const seeded = Boolean(variables && typeof variables === "object" && "seedBundled" in variables && variables.seedBundled);
      toast.success(seeded ? "Starter answers are loaded." : "Saved. Visitors can hear this answer right away.");
      setFaqOpen(false);
      setFaqSlug("");
      setFaqAliases("");
      setQEn("");
      setQHk("");
      setQCn("");
      setAEn("");
      setAHk("");
      setACn("");
      void client.invalidateQueries({ queryKey: ["admin-faqs"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  async function deleteResource(url: string, queryKey: string) {
    const response = await fetch(url, { method: "DELETE" });
    const json = (await response.json().catch(() => null)) as { error?: string } | null;
    if (!response.ok) throw new Error(json?.error || "Could not delete that.");
    await client.invalidateQueries({ queryKey: [queryKey] });
    toast.success("Deleted.");
  }

  function askToDelete(request: DeleteRequest) {
    setDeleteRequest(request);
  }

  async function confirmDelete() {
    if (!deleteRequest) return;
    setDeleting(true);
    try {
      await deleteRequest.run();
      setDeleteRequest(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete that.");
    } finally {
      setDeleting(false);
    }
  }

  if (!signedIn) {
    return (
      <main lang="en" className="min-h-dvh bg-[#f4f6f5]">
        <header className="flex h-16 items-center justify-center border-b border-black/[0.06] bg-white px-4">
          <Link href="/" aria-label="The University of Hong Kong">
            <HkuLogo className="h-9 sm:h-11" />
          </Link>
        </header>
        <div className="stage-bg relative grid min-h-[calc(100dvh-4rem)] place-items-center px-5 py-10">
          <div className="w-full max-w-md">
        <Card className={panel}>
          <CardHeader>
            <CardTitle className="font-[family-name:var(--font-display)] text-3xl">Sign in</CardTitle>
            <CardDescription>Use your staff email and password to manage the campus guide.</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                void (async () => {
                  const response = await fetch("/api/auth/login", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ email, password }),
                  });
                  const json = (await response.json().catch(() => null)) as { error?: string } | null;
                  if (!response.ok) {
                    toast.error(json?.error || "Sign-in failed. Check the email and password.");
                    return;
                  }
                  window.location.assign(`/${locale}/admin`);
                })();
              }}
            >
              <Field label="Email" htmlFor="admin-email">
                <Input
                  id="admin-email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  data-testid="admin-email"
                />
              </Field>
              <Field label="Password" htmlFor="admin-password">
                <Input
                  id="admin-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  data-testid="admin-password"
                />
              </Field>
              <Button type="submit">Sign in</Button>
            </form>
          </CardContent>
        </Card>
          </div>
        </div>
      </main>
    );
  }

  const providerLoading = providers.isLoading;

  const current = sections.find((item) => item.id === section) ?? sections[0];

  return (
    <div lang="en" className="min-h-dvh bg-[#f4f6f5] lg:grid lg:grid-cols-[17.5rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-black/[0.06] bg-white lg:flex">
        <div className="flex h-16 items-center border-b border-black/[0.06] px-5">
          <HkuLogo className="h-10" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
          <p className="px-3 pb-2 text-xs font-semibold tracking-[0.14em] text-[#5c6b63] uppercase">Campus guide</p>
          <NavLinks section={section} onChange={chooseSection} />
        </div>
        <SideFooter onSignOut={signOut} />
      </aside>

      <div className="stage-bg relative min-h-dvh min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-black/[0.06] bg-white px-4 lg:hidden">
          <HkuLogo className="h-8 max-w-[68vw]" />
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button type="button" variant="outline" size="icon" className="rounded-full" aria-label="Open menu">
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="flex h-full w-[18.5rem] flex-col gap-0 bg-white p-0 sm:max-w-[18.5rem]">
              <SheetTitle className="sr-only">Admin menu</SheetTitle>
              <div className="flex h-16 items-center border-b border-black/[0.06] px-5 pr-12">
                <HkuLogo className="h-8" />
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
                <p className="px-3 pb-2 text-xs font-semibold tracking-[0.14em] text-[#5c6b63] uppercase">Campus guide</p>
                <NavLinks section={section} onChange={chooseSection} />
              </div>
              <SideFooter onSignOut={signOut} />
            </SheetContent>
          </Sheet>
        </header>

        <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <header className="grid gap-1">
            <p className="text-xs font-semibold tracking-[0.14em] text-primary uppercase">Admin</p>
            <h1 className="font-[family-name:var(--font-display)] text-3xl text-[#17211c] sm:text-4xl">{current.label}</h1>
            <p className="max-w-2xl text-sm leading-6 text-muted-foreground">{pageIntro[section]}</p>
          </header>

      <Tabs value={section} onValueChange={(value) => setSection(value as SectionId)} className="grid gap-4">
        <TabsContent value="overview" className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className={panel}>
              <CardHeader className="pb-2">
                <CardDescription className="min-h-10">Questions asked</CardDescription>
                <CardTitle className="font-[family-name:var(--font-display)] text-4xl">{stats.isLoading ? "—" : (stats.data?.totalQueries ?? 0)}</CardTitle>
                <p className="text-xs leading-5 text-muted-foreground">Includes Tier 0 client FAQs, Layer 1, cache, and AI turns.</p>
              </CardHeader>
            </Card>
            <Card className={panel}>
              <CardHeader className="pb-2">
                <CardDescription className="min-h-10">Layer 1 & cache hit rate</CardDescription>
                <CardTitle className="font-[family-name:var(--font-display)] text-4xl text-primary">{stats.isLoading ? "—" : `${stats.data?.faqHitRate ?? 0}%`}</CardTitle>
                <p className="text-xs leading-5 text-muted-foreground">
                  Instant zero-LLM answers ({stats.data?.semanticCacheHits ?? 0} semantic cache hits).
                </p>
              </CardHeader>
            </Card>
            <Card className={panel}>
              <CardHeader className="pb-2">
                <CardDescription className="min-h-10">Latency / TTFT</CardDescription>
                <CardTitle className="font-[family-name:var(--font-display)] text-4xl">{stats.isLoading ? "—" : `${stats.data?.avgLatencyMs ?? 0} ms`}</CardTitle>
                <p className="text-xs leading-5 text-muted-foreground">
                  Avg TTFT: {stats.data?.avgTtftMs ?? 0} ms · Tokens: {((stats.data?.totalPromptTokens ?? 0) + (stats.data?.totalCompletionTokens ?? 0)).toLocaleString()}
                </p>
              </CardHeader>
            </Card>
            <Card className={panel}>
              <CardHeader className="pb-2">
                <CardDescription className="min-h-10">Visitor feedback</CardDescription>
                <CardTitle className="font-[family-name:var(--font-display)] text-4xl">
                  {stats.isLoading ? "—" : `${stats.data?.positiveVotes ?? 0} / ${stats.data?.negativeVotes ?? 0}`}
                </CardTitle>
                <p className="text-xs leading-5 text-muted-foreground">
                  Thumbs up / down · {stats.data?.pendingCandidates ?? 0} queued for Layer 1 review.
                </p>
              </CardHeader>
            </Card>
          </div>

          <Card data-testid="admin-chat-config" className={panel}>
            <CardHeader>
              <CardTitle>Connections</CardTitle>
              <CardDescription>
                Working means that subsystem is configured and active. Hybrid RRF and Redis rate limiting degrade cleanly when keys are omitted.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ConnectionRow
                name="Chat (Layer 2)"
                detail={`Writes a grounded answer when Layer 1 misses. Model: ${providers.data?.chatModel ?? "DeepSeek"}.`}
                ready={providers.data?.deepseek}
                loading={providerLoading}
              />
              <ConnectionRow
                name="Search & Cache"
                detail={
                  providers.data?.embeddingReady
                    ? `Hybrid pgvector + Postgres FTS + BM25 RRF (${providers.data.embeddingModel}).`
                    : "Postgres FTS + pg_trgm + BM25 + Layer 1.5 fuzzy cache active (no extra API key needed)."
                }
                ready={providers.data?.searchReady}
                loading={providerLoading}
              />
              <ConnectionRow
                name="Voice"
                detail={`Speaks replies out loud. Model: ${providers.data?.speechModel ?? "Fish Audio"}.`}
                ready={providers.data?.fishAudio}
                loading={providerLoading}
              />
              <ConnectionRow
                name="Storage & Rate Limit"
                detail="Supabase Postgres (FAQs, documents, feedback queue, response cache, distributed rate limiting) & Storage."
                ready={providers.data?.supabase}
                loading={providerLoading}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="candidates" className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs leading-5 text-muted-foreground">
              Only verified, standalone, evergreen replies appear here. Nothing is auto-published to Layer 1 without staff approval.
            </p>
            <Button type="button" onClick={() => scanCandidates.mutate()} disabled={scanCandidates.isPending}>
              <RefreshCw className={cn("size-4", scanCandidates.isPending && "animate-spin")} />
              {scanCandidates.isPending ? "Scanning chats…" : "Scan recent chats"}
            </Button>
          </div>

          {(candidates.data?.candidates.length ?? 0) === 0 ? (
            <Card className={panel}>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No pending suggestions right now. Click “Scan recent chats” after visitors ask Layer 2 questions or click 👍.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4">
              {candidates.data?.candidates.map((item) => (
                <Card key={item.id} className={panel}>
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={item.candidate_type === "alias_expansion" ? "secondary" : "default"}>
                          {item.candidate_type === "alias_expansion"
                            ? `Alias for ${item.target_faq_slug}`
                            : `New Layer 1 FAQ · ${item.suggested_slug}`}
                        </Badge>
                        <Badge variant="outline">Asked {item.occurrence_count}×</Badge>
                        <Badge variant="outline" className="gap-1">
                          <ThumbsUp className="size-3" /> {item.positive_votes}
                        </Badge>
                        <Badge variant="outline">Grounded {Math.round(item.grounded_score * 100)}%</Badge>
                      </div>
                    </div>
                    <CardTitle className="pt-1 text-lg">{item.question_en}</CardTitle>
                    {item.grounded_reason ? <CardDescription>{item.grounded_reason}</CardDescription> : null}
                  </CardHeader>
                  <CardContent className="grid gap-3">
                    <div className="grid gap-2 rounded-xl bg-[#f4f6f5] p-3 text-xs leading-5">
                      <p>
                        <span className="font-semibold text-[#17211c]">Sample visitor phrasings:</span>{" "}
                        {item.sample_queries.join(" · ")}
                      </p>
                      <p>
                        <span className="font-semibold text-[#17211c]">EN:</span> {item.answer_en}
                      </p>
                      <p>
                        <span className="font-semibold text-[#17211c]">粵語:</span> {item.answer_zh_hk}
                      </p>
                      <p>
                        <span className="font-semibold text-[#17211c]">普通话:</span> {item.answer_zh_cn}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {item.candidate_type === "alias_expansion" && item.target_faq_slug ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={reviewCandidate.isPending}
                          onClick={() =>
                            reviewCandidate.mutate({
                              id: item.id,
                              action: "merge_alias",
                              targetFaqSlug: item.target_faq_slug ?? undefined,
                            })
                          }
                        >
                          <Check className="size-4" />
                          Add as alias to {item.target_faq_slug}
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant={item.candidate_type === "alias_expansion" ? "outline" : "default"}
                        disabled={reviewCandidate.isPending}
                        onClick={() => reviewCandidate.mutate({ id: item.id, action: "approve" })}
                      >
                        <Sparkles className="size-4" />
                        Promote to Layer 1 FAQ
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        disabled={reviewCandidate.isPending}
                        onClick={() => reviewCandidate.mutate({ id: item.id, action: "reject" })}
                      >
                        <X className="size-4" />
                        Dismiss
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="faqs" className="grid gap-4">
          <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => saveFaq.mutate({ seedBundled: true })} disabled={saveFaq.isPending}>
                <Database />
                Load starter answers
              </Button>
              <Dialog open={faqOpen} onOpenChange={setFaqOpen}>
                <DialogTrigger asChild>
                  <Button type="button">
                    <Plus />
                    Add an answer
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-2xl">
                  <DialogHeader>
                    <DialogTitle>Add a saved answer</DialogTitle>
                    <DialogDescription>
                      Visitors hear this as soon as their question matches. Write the question and the answer in all three languages.
                    </DialogDescription>
                  </DialogHeader>
                  <form
                    className="grid gap-4"
                    onSubmit={(event) => {
                      event.preventDefault();
                      saveFaq.mutate({
                        slug: faqSlug.trim().toLowerCase(),
                        category: faqCategory,
                        aliases: faqAliases
                          .split(",")
                          .map((item) => item.trim())
                          .filter(Boolean),
                        question_en: qEn,
                        question_zh_hk: qHk,
                        question_zh_cn: qCn,
                        answer_en: aEn,
                        answer_zh_hk: aHk,
                        answer_zh_cn: aCn,
                        links: [],
                        emotion: faqEmotion,
                      });
                    }}
                  >
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Field label="Short id" hint="A unique name with no spaces, used only in this list. Example: main-library.">
                        <Input value={faqSlug} onChange={(event) => setFaqSlug(event.target.value)} placeholder="main-library" required />
                      </Field>
                      <Field label="Kind" hint="What sort of answer this is.">
                        <Select value={faqCategory} onValueChange={(value) => setFaqCategory(value as CampusFaq["category"])}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {answerKinds.map((item) => (
                              <SelectItem key={item.value} value={item.value}>
                                {item.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </Field>
                      <Field label="Expression" hint="The face the character makes while speaking.">
                        <Select value={faqEmotion} onValueChange={(value) => setFaqEmotion(value as CampusFaq["emotion"])}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {expressions.map((item) => (
                              <SelectItem key={item.value} value={item.value}>
                                {item.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </Field>
                    </div>
                    <Field
                      label="Other ways to ask"
                      hint="Extra words a visitor might say, separated by commas. Include English, Cantonese, and Mandarin."
                    >
                      <Input
                        value={faqAliases}
                        onChange={(event) => setFaqAliases(event.target.value)}
                        placeholder="library, 圖書館, 图书馆"
                      />
                    </Field>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Field label="Question in English">
                        <Input value={qEn} onChange={(event) => setQEn(event.target.value)} required />
                      </Field>
                      <Field label="Question in Cantonese">
                        <Input value={qHk} onChange={(event) => setQHk(event.target.value)} required />
                      </Field>
                      <Field label="Question in Mandarin">
                        <Input value={qCn} onChange={(event) => setQCn(event.target.value)} required />
                      </Field>
                    </div>
                    <Field label="Answer in English">
                      <Textarea value={aEn} onChange={(event) => setAEn(event.target.value)} required />
                    </Field>
                    <Field label="Answer in Cantonese">
                      <Textarea value={aHk} onChange={(event) => setAHk(event.target.value)} required />
                    </Field>
                    <Field label="Answer in Mandarin">
                      <Textarea value={aCn} onChange={(event) => setACn(event.target.value)} required />
                    </Field>
                    <DialogFooter>
                      <Button type="submit" disabled={saveFaq.isPending}>
                        {saveFaq.isPending ? "Saving…" : "Save answer"}
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            Load starter answers puts the answers that shipped with the app into this list. Deleting always asks you to confirm first.
          </p>

          <Card className={cn(panel, "py-0")}>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Short id</TableHead>
                    <TableHead>Kind</TableHead>
                    <TableHead>Question in English</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(faqs.data?.faqs.length ?? 0) === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                        No saved answers yet. Add one, or load the starter answers.
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {faqs.data?.faqs.map((item) => (
                    <TableRow key={item.slug}>
                      <TableCell className="font-mono text-xs">{item.slug}</TableCell>
                      <TableCell>
                        <Badge variant="outline">{kindLabel(item.category)}</Badge>
                      </TableCell>
                      <TableCell className="max-w-xs truncate">{item.question_en}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          onClick={() =>
                            askToDelete({
                              title: "Delete this saved answer?",
                              description: `“${item.question_en}” will be removed. Visitors will no longer hear it. This cannot be undone.`,
                              run: () => deleteResource(`/api/admin/faqs?slug=${encodeURIComponent(item.slug)}`, "admin-faqs"),
                            })
                          }
                        >
                          <Trash2 />
                          Delete
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="knowledge" className="grid gap-4">
          <Card className={panel}>
            <CardHeader>
              <CardTitle>Add a document</CardTitle>
              <CardDescription>
                Paste longer campus notes, such as a webpage or a handbook page. The guide searches these when none of the saved answers fit.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="grid gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  ingest.mutate({ title, sourceUrl, markdown, locale: docLocale });
                }}
              >
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <Field label="Title" hint="A name you will recognize in the list below.">
                      <Input value={title} onChange={(event) => setTitle(event.target.value)} required />
                    </Field>
                  </div>
                  <Field label="Language of this text" hint="The language you are pasting.">
                    <Select value={docLocale} onValueChange={(value) => setDocLocale(value as "en" | "zh-HK" | "zh-CN")}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {textLanguages.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                <Field label="Link" hint="Where this text came from. Used so the guide can show its source.">
                  <Input
                    value={sourceUrl}
                    onChange={(event) => setSourceUrl(event.target.value)}
                    placeholder="https://"
                    required
                  />
                </Field>
                <Field label="Text" hint="Paste the notes here. Headings and short paragraphs work best.">
                  <Textarea value={markdown} onChange={(event) => setMarkdown(event.target.value)} required className="min-h-32" />
                </Field>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="submit" disabled={ingest.isPending}>
                    <FileText />
                    {ingest.isPending ? "Saving…" : "Save document"}
                  </Button>
                  <Button type="button" variant="outline" onClick={() => ingest.mutate({ bundled: true })} disabled={ingest.isPending}>
                    Reload built-in notes
                  </Button>
                </div>
                <p className="text-xs leading-5 text-muted-foreground">
                  Reload built-in notes puts the campus notes that shipped with the app back into search. It does not delete documents you added.
                </p>
              </form>
            </CardContent>
          </Card>

          <Card className={cn(panel, "pb-0")}>
            <CardHeader>
              <CardTitle>Documents the guide can search</CardTitle>
              <CardDescription>Built-in notes stay with the app. Documents you added can be deleted after you confirm.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>Link</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(documents.data?.documents.length ?? 0) === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                        No documents yet. Add one above, or reload the built-in notes.
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {documents.data?.documents.map((document) => (
                    <TableRow key={`${document.bundled}-${document.sourceUrl}`}>
                      <TableCell className="font-medium">{document.title}</TableCell>
                      <TableCell className="max-w-xs truncate text-xs text-muted-foreground">{document.sourceUrl}</TableCell>
                      <TableCell>
                        <Badge variant={document.bundled ? "secondary" : "default"}>
                          {document.bundled ? "Built-in" : `Added · ${document.chunks} parts`}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {document.bundled ? (
                          <span className="text-xs text-muted-foreground">Kept</span>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            onClick={() =>
                              askToDelete({
                                title: "Delete this document?",
                                description: `“${document.title}” will leave search. Visitors will no longer get answers from it. This cannot be undone.`,
                                run: () =>
                                  deleteResource(`/api/ingest?sourceUrl=${encodeURIComponent(document.sourceUrl)}`, "documents"),
                              })
                            }
                          >
                            <Trash2 />
                            Delete
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="models" className="grid gap-4">
          <Card className={panel}>
            <CardHeader>
              <CardTitle>Upload a character</CardTitle>
              <CardDescription>
                Upload a Live2D pack as a .zip file. The character marked “Showing now” is the one visitors see on the main page.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="grid gap-4"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const formEl = event.currentTarget;
                  const data = new FormData(formEl);
                  data.set("activate", "true");
                  const response = await fetch("/api/admin/models", { method: "POST", body: data });
                  const json = (await response.json()) as { error?: string };
                  if (!response.ok) toast.error(json.error || "Upload failed. Check that the file is a .zip.");
                  else {
                    toast.success("Uploaded. Visitors will see this character.");
                    formEl.reset();
                    void client.invalidateQueries({ queryKey: ["admin-models"] });
                  }
                }}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Name" hint="A name for this list. Visitors do not see it.">
                    <Input name="name" placeholder="HKU guide" />
                  </Field>
                  <Field label="Zip file" hint="The Live2D model pack.">
                    <Input name="file" type="file" accept=".zip,application/zip" required />
                  </Field>
                </div>
                <Button type="submit" className="w-fit">
                  <Upload />
                  Upload and show this character
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className={cn(panel, "pb-0")}>
            <CardHeader>
              <CardTitle>Characters you have uploaded</CardTitle>
              <CardDescription>Show this one switches the character visitors see. Delete asks you to confirm first.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>File size</TableHead>
                    <TableHead>On the main page</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(models.data?.models.length ?? 0) === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                        No characters uploaded yet. Add a .zip above.
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {models.data?.models.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-medium">{item.name}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{(item.size_bytes / (1024 * 1024)).toFixed(1)} MB</TableCell>
                      <TableCell>
                        {item.is_active ? (
                          <Badge className="gap-1">
                            <CheckCircle2 className="size-3" />
                            Showing now
                          </Badge>
                        ) : (
                          <Badge variant="secondary">Not in use</Badge>
                        )}
                      </TableCell>
                      <TableCell className="space-x-2 text-right">
                        {item.is_active ? null : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              const response = await fetch("/api/admin/models", {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ id: item.id }),
                              });
                              if (!response.ok) {
                                toast.error("Could not switch the character.");
                                return;
                              }
                              toast.success("Visitors will see this character now.");
                              void client.invalidateQueries({ queryKey: ["admin-models"] });
                            }}
                          >
                            Show this one
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          onClick={() =>
                            askToDelete({
                              title: "Delete this character?",
                              description: item.is_active
                                ? `“${item.name}” is showing now. Deleting it removes the file, and the main page stays empty until you upload or choose another character.`
                                : `“${item.name}” will be removed. This cannot be undone.`,
                              run: () => deleteResource(`/api/admin/models?id=${encodeURIComponent(item.id)}`, "admin-models"),
                            })
                          }
                        >
                          <Trash2 />
                          Delete
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="voices">
          <VoicesScreen embedded />
        </TabsContent>

        <TabsContent value="admins" className="grid gap-4">
          <Card className={panel}>
            <CardHeader>
              <CardTitle>Grant staff access</CardTitle>
              <CardDescription>
                Add an authorized HKU staff email in Supabase. Create their login in Supabase Auth and they can sign in immediately.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end"
                onSubmit={(event) => {
                  event.preventDefault();
                  addStaff.mutate({ email: newAdminEmail.trim(), role: newAdminRole });
                }}
              >
                <Field label="Staff email">
                  <Input
                    type="email"
                    value={newAdminEmail}
                    onChange={(event) => setNewAdminEmail(event.target.value)}
                    placeholder="staff@hku.hk"
                    required
                  />
                </Field>
                <Field label="Role">
                  <Select value={newAdminRole} onValueChange={(value) => setNewAdminRole(value as AdminRole)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="admin">Admin</SelectItem>
                      <SelectItem value="editor">Editor</SelectItem>
                      <SelectItem value="owner">Owner</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Button type="submit" disabled={addStaff.isPending}>
                  <Plus className="size-4" />
                  {addStaff.isPending ? "Saving…" : "Add staff"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className={cn(panel, "pb-0")}>
            <CardHeader>
              <CardTitle>Authorized staff</CardTitle>
              <CardDescription>Stored in Supabase `public.admin_users` and synced to Auth role claims.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Linked Auth user</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(staff.data?.admins.length ?? 0) === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                        No staff records yet.
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {staff.data?.admins.map((member) => {
                    const isSelf = member.email.toLowerCase() === staff.data?.currentEmail?.toLowerCase();
                    return (
                      <TableRow key={member.id}>
                        <TableCell className="font-medium">
                          {member.email} {isSelf ? <Badge variant="secondary" className="ml-2">You</Badge> : null}
                        </TableCell>
                        <TableCell>
                          <Badge variant={member.role === "owner" ? "default" : "outline"}>{member.role}</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {member.user_id ? "Connected" : "Pending first login"}
                        </TableCell>
                        <TableCell className="text-right">
                          {isSelf ? (
                            <span className="text-xs text-muted-foreground">Current session</span>
                          ) : (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:text-destructive"
                              onClick={() =>
                                askToDelete({
                                  title: "Revoke admin access?",
                                  description: `${member.email} will no longer be able to open /admin.`,
                                  run: () =>
                                    deleteResource(`/api/admin/admins?id=${encodeURIComponent(member.id)}`, "admin-staff"),
                                })
                              }
                            >
                              <Trash2 />
                              Remove
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog
        open={deleteRequest !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteRequest(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{deleteRequest?.title ?? "Delete this?"}</DialogTitle>
            <DialogDescription>{deleteRequest?.description ?? "This cannot be undone."}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteRequest(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={() => void confirmDelete()} disabled={deleting} data-testid="confirm-delete">
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
        </main>
      </div>
    </div>
  );
}

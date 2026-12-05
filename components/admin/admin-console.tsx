"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Calendar,
  Check,
  ChevronRight,
  Database,
  FileText,
  LogOut,
  Menu,
  MessageSquareText,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  ThumbsUp,
  Trash2,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { VoicesScreen } from "@/components/voices/voices-screen";
import { Link } from "@/i18n/navigation";
import type { AdminRole, AdminUserRecord } from "@/lib/auth";
import type { CampusFaq } from "@/lib/rag/faq-utils";
import type { FaqCandidateRecord, Live2DModelRecord, StatsRange, UsageSeriesPoint, UsageStats } from "@/lib/rag/store";
import { cn } from "@/lib/utils";

type DocumentRow = { sourceUrl: string; title: string; chunks: number; bundled: boolean };

type ProviderStatusResponse = {
  deepseek: boolean;
  fishAudio: boolean;
  supabase: boolean;
  distributedRateLimit: boolean;
  chatProvider: string;
  chatModel: string;
  chatReady: boolean;
  searchReady: boolean;
  speechProvider: string;
  speechModel: string;
  speechReady: boolean;
};

type DeleteRequest = {
  title: string;
  description: string;
  run: () => Promise<void>;
};

type FaqFormState = {
  mode: "create" | "edit" | "promote";
  candidateId?: string;
  slug: string;
  category: CampusFaq["category"];
  emotion: CampusFaq["emotion"];
  aliases: string[];
  question_en: string;
  question_zh_hk: string;
  question_zh_cn: string;
  answer_en: string;
  answer_zh_hk: string;
  answer_zh_cn: string;
  links: CampusFaq["links"];
};

const EMPTY_FAQ_FORM: FaqFormState = {
  mode: "create",
  slug: "",
  category: "faq",
  emotion: "happy",
  aliases: [],
  question_en: "",
  question_zh_hk: "",
  question_zh_cn: "",
  answer_en: "",
  answer_zh_hk: "",
  answer_zh_cn: "",
  links: [],
};

const answerKinds: { value: CampusFaq["category"]; label: string }[] = [
  { value: "faq", label: "General" },
  { value: "poi", label: "Place" },
  { value: "hours", label: "Hours" },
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
  { value: "zh-HK" as const, label: "粵語" },
  { value: "zh-CN" as const, label: "普通话" },
];

type SectionId = "overview" | "candidates" | "faqs" | "knowledge" | "models" | "voices" | "admins";
type LangTab = "en" | "zh-HK" | "zh-CN";

type NavItem = {
  id: SectionId;
  label: string;
  group: string;
  icon: typeof Activity;
};

const navGroups: { label: string | null; items: NavItem[] }[] = [
  {
    label: "Dashboard",
    items: [
      { id: "overview", label: "Overview", group: "Dashboard", icon: Activity },
      { id: "candidates", label: "Review queue", group: "Dashboard", icon: Sparkles },
    ],
  },
  {
    label: "Knowledge",
    items: [
      { id: "faqs", label: "Saved answers", group: "Knowledge", icon: MessageSquareText },
      { id: "knowledge", label: "Documents", group: "Knowledge", icon: FileText },
    ],
  },
  {
    label: "Avatar & Voice",
    items: [
      { id: "models", label: "Characters", group: "Avatar & Voice", icon: UserRound },
      { id: "voices", label: "Voices", group: "Avatar & Voice", icon: AudioLines },
    ],
  },
  {
    label: "Administration",
    items: [{ id: "admins", label: "Staff", group: "Administration", icon: ShieldCheck }],
  },
];

const allNavItems: NavItem[] = navGroups.flatMap((g) => g.items);

const cfCard = "rounded-xl border border-black/[0.09] bg-white";

function kindLabel(value: string) {
  return answerKinds.find((item) => item.value === value)?.label ?? value;
}

function toSlug(input: string) {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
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

/** Cloudflare-style interactive line chart with dashed hover crosshair, active point dot, and floating tooltip. */
function CfLineChart({
  title,
  value,
  badge,
  series,
  accessor,
  formatValue = (v) => v.toLocaleString(),
  tall = true,
}: {
  title: string;
  value: string | number;
  badge?: string;
  series: UsageSeriesPoint[];
  accessor: (p: UsageSeriesPoint) => number;
  formatValue?: (v: number) => string;
  tall?: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const plotRef = useRef<HTMLDivElement>(null);

  const values = series.map(accessor);
  const maxVal = Math.max(0, ...values);
  const hasData = values.some((v) => v > 0);
  const w = 420;
  const h = tall ? 132 : 76;
  const padY = 10;
  const chartH = h - padY * 2;
  const yMax = Math.max(2, Math.ceil(maxVal * 1.15));

  const coords = values.map((v, i) => {
    const x = values.length <= 1 ? 0 : (i / (values.length - 1)) * w;
    const y = padY + chartH - (v / yMax) * chartH;
    return { x, y, v };
  });

  const linePath = coords.length > 0 ? `M ${coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" L ")}` : "";
  const areaPath = coords.length > 0 ? `${linePath} L ${w},${h - padY} L 0,${h - padY} Z` : "";
  const ticks = tall ? [yMax, Math.round(yMax * 0.75), Math.round(yMax * 0.5), Math.round(yMax * 0.25), 0] : [];

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!hasData || series.length === 0 || !plotRef.current) return;
    const rect = plotRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const idx = Math.round(ratio * (series.length - 1));
    setHoverIdx(idx);
  };

  const activePoint = hoverIdx !== null && hoverIdx < series.length ? series[hoverIdx] : null;
  const activeCoord = hoverIdx !== null && hoverIdx < coords.length ? coords[hoverIdx] : null;
  const activePercentX = hoverIdx !== null && series.length > 1 ? (hoverIdx / (series.length - 1)) * 100 : 0;
  const flipLeft = activePercentX > 58;

  return (
    <div className={cn(cfCard, "flex flex-col justify-between p-4 transition-colors duration-150 hover:border-black/[0.15]")}>
      <div>
        <p className="text-xs font-medium text-[#55635c]">{title}</p>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="text-2xl font-semibold tracking-tight text-[#14201b] tabular-nums">{value}</span>
          {badge ? <span className="text-xs font-medium text-[#0e6b48] tabular-nums">{badge}</span> : null}
        </div>
      </div>

      <div className={cn("relative mt-3 select-none", tall ? "h-[140px]" : "h-[78px]")}>
        {hasData ? (
          <div className="flex h-full items-stretch gap-2">
            <div
              ref={plotRef}
              onPointerMove={handlePointerMove}
              onPointerLeave={() => setHoverIdx(null)}
              className="relative h-full min-w-0 flex-1 cursor-crosshair"
            >
              <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-full w-full overflow-visible">
                <defs>
                  <linearGradient id={`cf-grad-${title.replace(/\W+/g, "")}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0e6b48" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="#0e6b48" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {tall
                  ? [0, 0.25, 0.5, 0.75, 1].map((frac) => {
                      const y = padY + chartH * frac;
                      return (
                        <line
                          key={frac}
                          x1={0}
                          x2={w}
                          y1={y}
                          y2={y}
                          stroke="rgba(20,40,32,0.07)"
                          strokeWidth={1}
                        />
                      );
                    })
                  : null}
                <path d={areaPath} fill={`url(#cf-grad-${title.replace(/\W+/g, "")})`} />
                <path
                  d={linePath}
                  fill="none"
                  stroke="#0e6b48"
                  strokeWidth={tall ? 1.8 : 1.6}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </svg>

              {/* Dashed vertical crosshair + crisp active marker dot */}
              {activeCoord && activePoint ? (
                <>
                  <div
                    aria-hidden
                    className="pointer-events-none absolute top-1.5 bottom-1.5 border-l border-dashed border-[#8a9991]"
                    style={{ left: `${activePercentX}%` }}
                  />
                  <div
                    aria-hidden
                    className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#0e6b48] shadow-xs"
                    style={{
                      left: `${activePercentX}%`,
                      top: `${(activeCoord.y / h) * 100}%`,
                    }}
                  />
                  {/* Floating Cloudflare-style hover tooltip */}
                  <div
                    className={cn(
                      "pointer-events-none absolute bottom-2 z-20 min-w-[168px] rounded-lg border border-black/[0.1] bg-white px-3 py-2 shadow-[0_6px_20px_rgba(16,32,24,0.12)] transition-opacity duration-100",
                      flipLeft ? "-translate-x-[calc(100%+10px)]" : "translate-x-[10px]",
                    )}
                    style={{ left: `${activePercentX}%` }}
                  >
                    <p className="text-[11px] font-semibold text-[#14201b] tabular-nums">
                      {activePoint.timestamp || activePoint.label}
                    </p>
                    <div className="mt-1.5 flex items-center justify-between gap-4 text-xs">
                      <span className="flex items-center gap-1.5 text-[#55635c]">
                        <span className="size-2 rounded-full bg-[#0e6b48]" />
                        {title}
                      </span>
                      <span className="font-semibold text-[#14201b] tabular-nums">
                        {formatValue(activeCoord.v)}
                      </span>
                    </div>
                  </div>
                </>
              ) : null}
            </div>

            {tall ? (
              <div className="flex w-7 flex-col justify-between py-1 text-right text-[10px] text-[#7a8780] tabular-nums">
                {ticks.map((tick, idx) => (
                  <span key={idx}>{tick}</span>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="relative flex h-full items-center justify-center">
            <svg viewBox="0 0 360 72" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
              <path
                d="M0,48 C45,42 70,58 115,44 C160,30 190,18 225,38 C260,56 300,32 360,46"
                fill="none"
                stroke="rgba(20,40,32,0.08)"
                strokeWidth="1.5"
              />
            </svg>
            <span className="relative z-10 rounded-full border border-black/[0.08] bg-[#f7f9f8] px-3 py-0.5 text-[11px] font-medium text-[#64736b]">
              No data
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function SidebarNav({
  section,
  collapsed,
  pendingCount,
  onChange,
  onOpenSearch,
}: {
  section: SectionId;
  collapsed: boolean;
  pendingCount: number;
  onChange: (id: SectionId) => void;
  onOpenSearch: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2.5 py-3">
      {/* Cloudflare-style Quick Search button */}
      <button
        type="button"
        onClick={onOpenSearch}
        title="Quick search (⌘K)"
        className={cn(
          "flex h-9 cursor-pointer items-center rounded-lg border border-black/[0.1] bg-white text-xs text-[#64736b] transition-colors duration-150 hover:border-black/20 hover:text-[#14201b]",
          collapsed ? "justify-center px-0" : "justify-between px-2.5",
        )}
      >
        <span className="flex items-center gap-2">
          <Search className="size-3.5 shrink-0" />
          {collapsed ? null : <span>Quick search…</span>}
        </span>
        {collapsed ? null : (
          <kbd className="rounded border border-black/[0.08] bg-[#f6f8f7] px-1.5 py-0.5 font-sans text-[10px] font-medium text-[#64736b]">
            ⌘K
          </kbd>
        )}
      </button>

      <nav className="grid gap-4" aria-label="Admin navigation">
        {navGroups.map((group, gi) => (
          <div key={gi} className="grid gap-0.5">
            {group.label && !collapsed ? (
              <p className="px-2.5 pb-1 text-[11px] font-medium text-[#7b8981]">{group.label}</p>
            ) : null}
            {group.items.map((item) => {
              const active = section === item.id;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={collapsed ? item.label : undefined}
                  aria-current={active ? "page" : undefined}
                  onClick={() => onChange(item.id)}
                  className={cn(
                    "group flex h-9 cursor-pointer items-center rounded-lg text-[13px] font-medium transition-all duration-150 ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.985]",
                    collapsed ? "justify-center px-0" : "justify-between px-2.5",
                    active
                      ? "bg-[#ebf4ef] text-[#0e3d2c]"
                      : "text-[#313f38] hover:bg-[#f3f6f4] hover:text-[#14201b]",
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={cn(
                        "size-4 shrink-0 transition-colors",
                        active ? "text-[#0e6b48]" : "text-[#63726a] group-hover:text-[#14201b]",
                      )}
                    />
                    {collapsed ? null : <span>{item.label}</span>}
                  </span>
                  {collapsed ? null : item.id === "candidates" && pendingCount > 0 ? (
                    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#0e6b48] px-1.5 text-[10px] font-semibold text-white tabular-nums">
                      {pendingCount}
                    </span>
                  ) : (
                    <ChevronRight
                      className={cn(
                        "size-3.5 transition-transform duration-150",
                        active ? "translate-x-0.5 text-[#0e6b48]" : "text-[#9aa7a0] opacity-0 group-hover:opacity-100",
                      )}
                    />
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
    </div>
  );
}

function LangSegmentedControl({ value, onChange }: { value: LangTab; onChange: (v: LangTab) => void }) {
  const idx = value === "en" ? 0 : value === "zh-HK" ? 1 : 2;
  return (
    <div className="relative grid h-9 w-full grid-cols-3 rounded-lg bg-[#eff3f0] p-1">
      <span
        aria-hidden
        className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-md bg-white shadow-2xs transition-transform duration-200 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none"
        style={{ transform: `translateX(${idx * 100}%)` }}
      />
      {(
        [
          { id: "en", label: "English" },
          { id: "zh-HK", label: "粵語" },
          { id: "zh-CN", label: "普通话" },
        ] as const
      ).map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onChange(tab.id)}
          className={cn(
            "relative z-10 cursor-pointer rounded-md text-xs font-medium transition-colors duration-150",
            value === tab.id ? "text-[#14201b]" : "text-[#617068] hover:text-[#14201b]",
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

function AliasChipInput({ aliases, onChange }: { aliases: string[]; onChange: (next: string[]) => void }) {
  const [draft, setDraft] = useState("");

  const commit = (raw: string) => {
    const items = raw
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (items.length === 0) return;
    onChange([...new Set([...aliases, ...items])]);
    setDraft("");
  };

  return (
    <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-black/[0.14] bg-white px-2.5 py-1.5 focus-within:border-[#0e6b48] focus-within:ring-2 focus-within:ring-[#0e6b48]/15">
      {aliases.map((alias) => (
        <span
          key={alias}
          className="inline-flex items-center gap-1 rounded-md bg-[#ebf4ef] px-2 py-0.5 text-xs font-medium text-[#0e3d2c]"
        >
          {alias}
          <button
            type="button"
            aria-label={`Remove ${alias}`}
            onClick={() => onChange(aliases.filter((a) => a !== alias))}
            className="cursor-pointer rounded-full p-0.5 text-[#496356] transition-colors hover:bg-black/10 hover:text-foreground"
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            commit(draft);
          } else if (e.key === "Backspace" && !draft && aliases.length > 0) {
            onChange(aliases.slice(0, -1));
          }
        }}
        onBlur={() => commit(draft)}
        placeholder={aliases.length === 0 ? "Type keyword and press Enter…" : "Add…"}
        className="min-w-28 flex-1 bg-transparent text-sm outline-none placeholder:text-[#86948c]"
      />
    </div>
  );
}

export function AdminConsole({ signedIn, locale }: { signedIn: boolean; locale: string }) {
  const client = useQueryClient();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signingIn, setSigningIn] = useState(false);

  const [section, setSection] = useState<SectionId>("overview");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  // Command palette (⌘K)
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");

  // Saved answers
  const [faqSearch, setFaqSearch] = useState("");
  const [faqCategoryFilter, setFaqCategoryFilter] = useState<string>("all");
  const [faqEditorOpen, setFaqEditorOpen] = useState(false);
  const [faqForm, setFaqForm] = useState<FaqFormState>(EMPTY_FAQ_FORM);
  const [faqLangTab, setFaqLangTab] = useState<LangTab>("en");
  const [slugTouched, setSlugTouched] = useState(false);

  // Documents
  const [docSearch, setDocSearch] = useState("");
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [docTitle, setDocTitle] = useState("");
  const [docUrl, setDocUrl] = useState("");
  const [docMarkdown, setDocMarkdown] = useState("");
  const [docLocale, setDocLocale] = useState<LangTab>("en");

  // Analytics time range
  const [statsRange, setStatsRange] = useState<StatsRange>("24h");

  // Candidates
  const [candStatusTab, setCandStatusTab] = useState<FaqCandidateRecord["status"]>("pending");
  const [candLang, setCandLang] = useState<Record<string, LangTab>>({});

  // Character upload
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [modelName, setModelName] = useState("");
  const [selectedZip, setSelectedZip] = useState<File | null>(null);
  const [uploadingModel, setUploadingModel] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Staff
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [newAdminRole, setNewAdminRole] = useState<AdminRole>("admin");

  // Delete dialog
  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Global ⌘K / Ctrl+K shortcut
  useEffect(() => {
    if (!signedIn) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [signedIn]);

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
    queryKey: ["admin-stats", statsRange],
    enabled: signedIn,
    queryFn: async () => {
      const res = await fetch(`/api/admin/stats?range=${encodeURIComponent(statsRange)}`);
      if (!res.ok) throw new Error("Failed to load stats.");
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
      if (!res.ok) throw new Error("Failed to load answers.");
      return (await res.json()) as { faqs: CampusFaq[] };
    },
  });

  const models = useQuery({
    queryKey: ["admin-models"],
    enabled: signedIn,
    queryFn: async () => {
      const res = await fetch("/api/admin/models");
      if (!res.ok) throw new Error("Failed to load characters.");
      return (await res.json()) as { models: Live2DModelRecord[] };
    },
  });

  const candidates = useQuery({
    queryKey: ["admin-candidates"],
    enabled: signedIn,
    queryFn: async () => {
      const res = await fetch("/api/admin/candidates");
      if (!res.ok) throw new Error("Failed to load review queue.");
      return (await res.json()) as { candidates: FaqCandidateRecord[] };
    },
  });

  const staff = useQuery({
    queryKey: ["admin-staff"],
    enabled: signedIn,
    queryFn: async () => {
      const res = await fetch("/api/admin/admins");
      if (!res.ok) throw new Error("Failed to load staff.");
      return (await res.json()) as { admins: AdminUserRecord[]; currentEmail: string | null };
    },
  });

  const ingest = useMutation({
    mutationFn: async (body: unknown) => {
      const response = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(json.error || "Could not save document.");
      return json;
    },
    onSuccess: (_data, variables) => {
      const bundled = Boolean(variables && typeof variables === "object" && "bundled" in variables && variables.bundled);
      toast.success(bundled ? "Built-in notes synced." : "Document saved.");
      if (!bundled) {
        setDocModalOpen(false);
        setDocTitle("");
        setDocUrl("");
        setDocMarkdown("");
      }
      void client.invalidateQueries({ queryKey: ["documents"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const saveFaq = useMutation({
    mutationFn: async (payload: { seedBundled: true } | { form: FaqFormState }) => {
      if ("seedBundled" in payload) {
        const res = await fetch("/api/admin/faqs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ seedBundled: true }),
        });
        const json = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(json.error || "Failed to load starters.");
        return { kind: "seed" as const };
      }

      const { form } = payload;
      const faqBody = {
        slug: form.slug.trim().toLowerCase(),
        category: form.category,
        aliases: form.aliases,
        question_en: form.question_en.trim(),
        question_zh_hk: form.question_zh_hk.trim() || form.question_en.trim(),
        question_zh_cn: form.question_zh_cn.trim() || form.question_zh_hk.trim() || form.question_en.trim(),
        answer_en: form.answer_en.trim(),
        answer_zh_hk: form.answer_zh_hk.trim() || form.answer_en.trim(),
        answer_zh_cn: form.answer_zh_cn.trim() || form.answer_zh_hk.trim() || form.answer_en.trim(),
        links: form.links,
        emotion: form.emotion,
      };

      if (form.mode === "promote" && form.candidateId) {
        const res = await fetch("/api/admin/candidates", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: form.candidateId, action: "approve", faq: faqBody }),
        });
        const json = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(json.error || "Could not promote answer.");
        return { kind: "promote" as const };
      }

      const res = await fetch("/api/admin/faqs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(faqBody),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not save answer.");
      return { kind: form.mode };
    },
    onSuccess: (res) => {
      toast.success(
        res.kind === "seed"
          ? "Starter answers loaded."
          : res.kind === "promote"
            ? "Promoted to saved answers."
            : res.kind === "edit"
              ? "Answer updated."
              : "Answer created.",
      );
      setFaqEditorOpen(false);
      setFaqForm(EMPTY_FAQ_FORM);
      void client.invalidateQueries({ queryKey: ["admin-faqs"] });
      void client.invalidateQueries({ queryKey: ["admin-candidates"] });
      void client.invalidateQueries({ queryKey: ["admin-stats"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const scanCandidates = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/admin/candidates", { method: "POST" });
      const json = (await res.json()) as { ok?: boolean; scanned?: number; created?: number; error?: string };
      if (!res.ok) throw new Error(json.error || "Scan failed.");
      return json;
    },
    onSuccess: (data) => {
      toast.success(`Scanned ${data.scanned ?? 0} chats · ${data.created ?? 0} new.`);
      void client.invalidateQueries({ queryKey: ["admin-candidates"] });
      void client.invalidateQueries({ queryKey: ["admin-stats"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const reviewCandidate = useMutation({
    mutationFn: async (payload: {
      id: string;
      action: "approve" | "merge_alias" | "reject" | "reopen";
      targetFaqSlug?: string;
    }) => {
      const res = await fetch("/api/admin/candidates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        status?: FaqCandidateRecord["status"];
        revertedFrom?: FaqCandidateRecord["status"];
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "Action failed.");
      return { ...json, id: payload.id, action: payload.action };
    },
    onSuccess: (data) => {
      if (data.action === "reopen") {
        toast.success(
          data.revertedFrom === "approved"
            ? "Reverted from Layer 1 and restored to pending."
            : data.revertedFrom === "merged_alias"
              ? "Removed merged aliases and restored to pending."
              : "Restored to pending.",
        );
      } else {
        const label =
          data.status === "approved"
            ? "Promoted to saved answers."
            : data.status === "merged_alias"
              ? "Aliases merged into existing FAQ."
              : "Dismissed from queue.";
        toast.success(label, {
          duration: 8000,
          action: {
            label: "Undo",
            onClick: () => reviewCandidate.mutate({ id: data.id, action: "reopen" }),
          },
        });
      }
      void client.invalidateQueries({ queryKey: ["admin-candidates"] });
      void client.invalidateQueries({ queryKey: ["admin-faqs"] });
      void client.invalidateQueries({ queryKey: ["admin-stats"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const addStaff = useMutation({
    mutationFn: async (payload: { email: string; role: AdminRole }) => {
      const res = await fetch("/api/admin/admins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(json.error || "Could not add staff.");
      return json;
    },
    onSuccess: () => {
      toast.success("Staff added.");
      setNewAdminEmail("");
      void client.invalidateQueries({ queryKey: ["admin-staff"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function openNewFaq() {
    setFaqForm(EMPTY_FAQ_FORM);
    setFaqLangTab("en");
    setSlugTouched(false);
    setFaqEditorOpen(true);
  }

  function openEditFaq(item: CampusFaq) {
    setFaqForm({
      mode: "edit",
      slug: item.slug,
      category: item.category,
      emotion: item.emotion,
      aliases: item.aliases,
      question_en: item.question_en,
      question_zh_hk: item.question_zh_hk,
      question_zh_cn: item.question_zh_cn,
      answer_en: item.answer_en,
      answer_zh_hk: item.answer_zh_hk,
      answer_zh_cn: item.answer_zh_cn,
      links: item.links ?? [],
    });
    setFaqLangTab("en");
    setSlugTouched(true);
    setFaqEditorOpen(true);
  }

  function openEditCandidate(item: FaqCandidateRecord) {
    setFaqForm({
      mode: "promote",
      candidateId: item.id,
      slug: item.suggested_slug,
      category: item.category,
      emotion: item.emotion,
      aliases: item.aliases,
      question_en: item.question_en,
      question_zh_hk: item.question_zh_hk,
      question_zh_cn: item.question_zh_cn,
      answer_en: item.answer_en,
      answer_zh_hk: item.answer_zh_hk,
      answer_zh_cn: item.answer_zh_cn,
      links: item.links ?? [],
    });
    setFaqLangTab("en");
    setSlugTouched(true);
    setFaqEditorOpen(true);
  }

  async function deleteResource(url: string, queryKey: string) {
    const response = await fetch(url, { method: "DELETE" });
    const json = (await response.json().catch(() => null)) as { error?: string } | null;
    if (!response.ok) throw new Error(json?.error || "Delete failed.");
    await client.invalidateQueries({ queryKey: [queryKey] });
    toast.success("Deleted.");
  }

  async function confirmDelete() {
    if (!deleteRequest) return;
    setDeleting(true);
    try {
      await deleteRequest.run();
      setDeleteRequest(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Delete failed.");
    } finally {
      setDeleting(false);
    }
  }

  async function handleModelUpload(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedZip) {
      toast.error("Select a .zip file first.");
      return;
    }
    setUploadingModel(true);
    try {
      const data = new FormData();
      data.set("name", modelName.trim() || selectedZip.name.replace(/\.zip$/i, ""));
      data.set("file", selectedZip);
      data.set("activate", "true");
      const response = await fetch("/api/admin/models", { method: "POST", body: data });
      const json = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(json.error || "Upload failed.");
      toast.success("Character uploaded and activated.");
      setModelModalOpen(false);
      setModelName("");
      setSelectedZip(null);
      void client.invalidateQueries({ queryKey: ["admin-models"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed.");
    } finally {
      setUploadingModel(false);
    }
  }

  const filteredFaqs = useMemo(() => {
    const list = faqs.data?.faqs ?? [];
    const q = faqSearch.trim().toLowerCase();
    return list.filter((item) => {
      if (faqCategoryFilter !== "all" && item.category !== faqCategoryFilter) return false;
      if (!q) return true;
      return (
        item.slug.toLowerCase().includes(q) ||
        item.question_en.toLowerCase().includes(q) ||
        item.question_zh_hk.toLowerCase().includes(q) ||
        item.question_zh_cn.toLowerCase().includes(q) ||
        item.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [faqs.data?.faqs, faqSearch, faqCategoryFilter]);

  const filteredDocs = useMemo(() => {
    const list = documents.data?.documents ?? [];
    const q = docSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((doc) => doc.title.toLowerCase().includes(q) || doc.sourceUrl.toLowerCase().includes(q));
  }, [documents.data?.documents, docSearch]);

  const maxAliases = useMemo(
    () => Math.max(1, ...(faqs.data?.faqs ?? []).map((f) => f.aliases.length)),
    [faqs.data?.faqs],
  );

  // Command palette matches
  const cmdMatches = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    const nav = allNavItems.filter((i) => !q || i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q));
    const faqHits = q
      ? (faqs.data?.faqs ?? [])
          .filter((f) => f.question_en.toLowerCase().includes(q) || f.slug.toLowerCase().includes(q))
          .slice(0, 5)
      : [];
    return { nav, faqHits };
  }, [cmdQuery, faqs.data?.faqs]);

  // --- Sign-in Gate ---
  if (!signedIn) {
    return (
      <main lang="en" className="min-h-dvh bg-[#fafafa] font-sans text-[#14201b]">
        <header className="flex h-14 items-center justify-between border-b border-black/[0.08] bg-white px-5">
          <Link href="/" aria-label="The University of Hong Kong" className="flex items-center gap-2.5">
            <HkuLogo />
          </Link>
          <Link href="/" className="inline-flex items-center gap-1 text-xs font-medium text-[#55635c] hover:text-[#14201b]">
            Back to guide <ArrowUpRight className="size-3.5" />
          </Link>
        </header>
        <div className="grid min-h-[calc(100dvh-3.5rem)] place-items-center px-4 py-10">
          <div className="admin-enter w-full max-w-sm rounded-xl border border-black/[0.09] bg-white p-6">
            <h1 className="text-lg font-semibold tracking-tight text-[#14201b]">Sign in to HKU Admin</h1>
            <form
              className="mt-5 grid gap-3.5"
              onSubmit={(event) => {
                event.preventDefault();
                setSigningIn(true);
                void (async () => {
                  try {
                    const response = await fetch("/api/auth/login", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ email, password }),
                    });
                    const json = (await response.json().catch(() => null)) as { error?: string } | null;
                    if (!response.ok) {
                      toast.error(json?.error || "Invalid credentials.");
                      return;
                    }
                    window.location.assign(`/${locale}/admin`);
                  } finally {
                    setSigningIn(false);
                  }
                })();
              }}
            >
              <div className="grid gap-1.5">
                <Label htmlFor="admin-email" className="text-xs font-medium text-[#4a5850]">
                  Email
                </Label>
                <Input
                  id="admin-email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  data-testid="admin-email"
                  className="h-9 rounded-lg border-black/[0.14]"
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="admin-password" className="text-xs font-medium text-[#4a5850]">
                  Password
                </Label>
                <Input
                  id="admin-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  data-testid="admin-password"
                  className="h-9 rounded-lg border-black/[0.14]"
                />
              </div>
              <Button type="submit" disabled={signingIn} className="mt-1 h-9 rounded-lg bg-[#0e6b48] hover:bg-[#0b583b]">
                {signingIn ? "Signing in…" : "Sign in"}
              </Button>
            </form>
          </div>
        </div>
      </main>
    );
  }

  const providerLoading = providers.isLoading;
  const allCandidates = candidates.data?.candidates ?? [];
  const candidateCounts = {
    pending: allCandidates.filter((c) => c.status === "pending").length,
    approved: allCandidates.filter((c) => c.status === "approved").length,
    merged_alias: allCandidates.filter((c) => c.status === "merged_alias").length,
    rejected: allCandidates.filter((c) => c.status === "rejected").length,
  };
  const visibleCandidates = allCandidates.filter((c) => c.status === candStatusTab);
  const pendingCount = candidateCounts.pending || stats.data?.pendingCandidates || 0;
  const current = allNavItems.find((item) => item.id === section) ?? allNavItems[0]!;
  const series = stats.data?.timeSeries ?? [];

  function refreshAll() {
    void client.invalidateQueries();
    toast.success("Refreshed.");
  }

  return (
    <div lang="en" className="flex h-dvh flex-col overflow-hidden bg-white font-sans text-[#14201b]">
      {/* Fixed global topbar */}
      <header className="z-30 flex h-16 shrink-0 items-center justify-between border-b border-black/[0.08] bg-white px-3 lg:px-0">
        <div className="flex items-center">
          {/* Left logo block aligned with sidebar width on desktop */}
          <div
            className={cn(
              "flex h-16 items-center gap-2 transition-[width] duration-200 ease-[cubic-bezier(0.2,0,0,1)] lg:border-r lg:border-black/[0.08] lg:px-4",
              sidebarCollapsed ? "lg:w-16 lg:justify-center lg:px-0" : "lg:w-60",
            )}
          >
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="size-8 rounded-lg lg:hidden" aria-label="Menu">
                  <Menu className="size-4" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="flex h-full w-64 flex-col gap-0 bg-white p-0">
                <SheetTitle className="sr-only">Admin navigation</SheetTitle>
                <div className="flex h-16 items-center border-b border-black/[0.08] px-4">
                  <HkuLogo className="h-9" />
                </div>
                <SidebarNav
                  section={section}
                  collapsed={false}
                  pendingCount={pendingCount}
                  onChange={chooseSection}
                  onOpenSearch={() => {
                    setMenuOpen(false);
                    setCmdOpen(true);
                  }}
                />
              </SheetContent>
            </Sheet>
            <HkuLogo className={cn("h-9 sm:h-10", sidebarCollapsed && "lg:hidden")} />
            {sidebarCollapsed ? (
              <Image
                src="/hku-crest.webp"
                alt="The University of Hong Kong"
                width={40}
                height={46}
                priority
                unoptimized
                className="hidden h-9 w-auto object-contain lg:block"
              />
            ) : null}
          </div>

          {/* Breadcrumb */}
          <div className="hidden items-center gap-1.5 pl-6 text-xs text-[#64736b] sm:flex">
            <span>{current.group}</span>
            <ChevronRight className="size-3.5 text-[#a1afa7]" />
            <span className="font-medium text-[#14201b]">{current.label}</span>
          </div>
        </div>

        {/* Top-right utility actions */}
        <div className="flex items-center gap-1 pr-1 lg:pr-4">
          <Link
            href="/"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[#313f38] transition-colors hover:bg-[#f2f5f3]"
          >
            <ArrowUpRight className="size-3.5 text-[#0e6b48]" />
            Guide
          </Link>
          <button
            type="button"
            onClick={refreshAll}
            title="Refresh data"
            className="grid size-8 cursor-pointer place-items-center rounded-lg text-[#55635c] transition-colors hover:bg-[#f2f5f3] hover:text-[#14201b]"
          >
            <RefreshCw className="size-3.5" />
          </button>
          <span className="mx-1 hidden h-4 w-px bg-black/[0.08] sm:inline-block" />
          {staff.data?.currentEmail ? (
            <span className="hidden px-2 text-xs text-[#64736b] md:inline">{staff.data.currentEmail}</span>
          ) : null}
          <button
            type="button"
            onClick={signOut}
            title="Sign out"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[#55635c] transition-colors hover:bg-[#f2f5f3] hover:text-[#14201b]"
          >
            <LogOut className="size-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      {/* Viewport-locked split: fixed Sidebar + independently scrolling Center Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside
          className={cn(
            "hidden h-full shrink-0 flex-col border-r border-black/[0.08] bg-white transition-[width] duration-200 ease-[cubic-bezier(0.2,0,0,1)] lg:flex",
            sidebarCollapsed ? "w-16" : "w-60",
          )}
        >
          <SidebarNav
            section={section}
            collapsed={sidebarCollapsed}
            pendingCount={pendingCount}
            onChange={chooseSection}
            onOpenSearch={() => setCmdOpen(true)}
          />
          {/* Bottom-left sidebar collapse toggle */}
          <div className="flex h-11 shrink-0 items-center border-t border-black/[0.08] px-3">
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="grid size-8 cursor-pointer place-items-center rounded-lg text-[#64736b] transition-colors hover:bg-[#f2f5f3] hover:text-[#14201b]"
            >
              {sidebarCollapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
            </button>
          </div>
        </aside>

        {/* Only this center main container scrolls */}
        <main className="min-w-0 flex-1 overflow-y-auto overscroll-contain bg-white">
          <div className="mx-auto max-w-6xl px-5 py-6 sm:px-8 lg:py-8">
            {/* Page Header Row */}
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <h1 className="text-[22px] font-semibold tracking-tight text-[#14201b]">
                  {section === "overview" ? "Analytics" : current.label}
                </h1>
                {section === "faqs" ? (
                  <span className="rounded-md border border-black/[0.08] bg-[#f7f9f8] px-2 py-0.5 text-xs font-medium text-[#55635c] tabular-nums">
                    {faqs.data?.faqs.length ?? 0}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {section === "overview" ? (
                  <>
                    <Select value={statsRange} onValueChange={(v) => setStatsRange(v as StatsRange)}>
                      <SelectTrigger
                        aria-label="Analytics time range"
                        className="h-8 w-auto min-w-[9.5rem] gap-1.5 rounded-lg border-black/[0.1] bg-white px-2.5 text-xs font-medium text-[#313f38]"
                      >
                        <Calendar className="size-3.5 shrink-0 text-[#64736b]" />
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent align="end">
                        <SelectItem value="6h">Last 6 hours</SelectItem>
                        <SelectItem value="24h">Last 24 hours</SelectItem>
                        <SelectItem value="7d">Last 7 days</SelectItem>
                        <SelectItem value="30d">Last 30 days</SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={refreshAll}
                      className="size-8 rounded-lg border-black/[0.1] p-0"
                      aria-label="Refresh analytics"
                    >
                      <RefreshCw className="size-3.5" />
                    </Button>
                  </>
                ) : null}

                {section === "candidates" ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => scanCandidates.mutate()}
                    disabled={scanCandidates.isPending}
                    className="h-8 rounded-lg bg-[#0e6b48] text-xs font-medium hover:bg-[#0b583b] active:scale-[0.98]"
                  >
                    <RefreshCw className={cn("size-3.5", scanCandidates.isPending && "animate-spin")} />
                    {scanCandidates.isPending ? "Scanning…" : "Scan chats"}
                  </Button>
                ) : null}

                {section === "faqs" ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => saveFaq.mutate({ seedBundled: true })}
                      disabled={saveFaq.isPending}
                      className="h-8 rounded-lg border-black/[0.12] bg-white text-xs font-medium hover:bg-[#f5f8f6]"
                    >
                      <Database className="size-3.5" />
                      Load starters
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={openNewFaq}
                      className="h-8 rounded-lg bg-[#0e6b48] text-xs font-medium hover:bg-[#0b583b] active:scale-[0.98]"
                    >
                      <Plus className="size-3.5" />
                      Add answer
                    </Button>
                  </>
                ) : null}

                {section === "knowledge" ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => ingest.mutate({ bundled: true })}
                      disabled={ingest.isPending}
                      className="h-8 rounded-lg border-black/[0.12] bg-white text-xs font-medium hover:bg-[#f5f8f6]"
                    >
                      <RefreshCw className={cn("size-3.5", ingest.isPending && "animate-spin")} />
                      Sync built-in
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setDocModalOpen(true)}
                      className="h-8 rounded-lg bg-[#0e6b48] text-xs font-medium hover:bg-[#0b583b] active:scale-[0.98]"
                    >
                      <Plus className="size-3.5" />
                      Add document
                    </Button>
                  </>
                ) : null}

                {section === "models" ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setModelModalOpen(true)}
                    className="h-8 rounded-lg bg-[#0e6b48] text-xs font-medium hover:bg-[#0b583b] active:scale-[0.98]"
                  >
                    <Plus className="size-3.5" />
                    Upload .zip
                  </Button>
                ) : null}
              </div>
            </div>

            {/* Section View */}
            <div key={section} className="admin-enter grid gap-5">
              {/* OVERVIEW (Cloudflare Analytics Bento) */}
              {section === "overview" ? (
                <>
                  {/* Top 2 Hero Chart Cards */}
                  <div className="admin-stagger grid gap-4 md:grid-cols-2">
                    <CfLineChart
                      title="Total requests"
                      value={stats.isLoading ? "—" : (stats.data?.totalQueries ?? 0).toLocaleString()}
                      badge={stats.data?.faqHitRate ? `${stats.data.faqHitRate}% instant` : undefined}
                      series={series}
                      accessor={(p) => p.queries}
                      tall
                    />
                    <CfLineChart
                      title="Layer 1 & cache hits"
                      value={
                        stats.isLoading
                          ? "—"
                          : (
                              (stats.data?.byTier?.client_faq ?? 0) +
                              (stats.data?.byTier?.db_faq ?? 0) +
                              (stats.data?.semanticCacheHits ?? 0)
                            ).toLocaleString()
                      }
                      badge="$0 LLM"
                      series={series}
                      accessor={(p) => p.instantHits}
                      tall
                    />
                  </div>

                  {/* Bottom 4 Metric Sparkline Cards */}
                  <div className="admin-stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <CfLineChart
                      title="Cache hit rate"
                      value={stats.isLoading ? "—" : `${stats.data?.faqHitRate ?? 0}%`}
                      series={series}
                      accessor={(p) => (p.queries > 0 ? Math.round((p.instantHits / p.queries) * 100) : 0)}
                      formatValue={(v) => `${v}%`}
                      tall={false}
                    />
                    <CfLineChart
                      title="Avg latency"
                      value={stats.isLoading ? "—" : `${stats.data?.avgLatencyMs ?? 0} ms`}
                      series={series}
                      accessor={(p) => p.avgLatencyMs}
                      formatValue={(v) => `${v} ms`}
                      tall={false}
                    />
                    <CfLineChart
                      title="Avg TTFT"
                      value={stats.isLoading ? "—" : `${stats.data?.avgTtftMs ?? 0} ms`}
                      series={series}
                      accessor={(p) => p.avgTtftMs}
                      formatValue={(v) => `${v} ms`}
                      tall={false}
                    />
                    <div className={cn(cfCard, "flex flex-col justify-between p-4")}>
                      <div>
                        <p className="text-xs font-medium text-[#55635c]">Feedback & queue</p>
                        <div className="mt-1 flex items-baseline gap-2">
                          <span className="text-2xl font-semibold tracking-tight text-[#14201b] tabular-nums">
                            {stats.isLoading ? "—" : `${stats.data?.positiveVotes ?? 0} / ${stats.data?.negativeVotes ?? 0}`}
                          </span>
                          <span className="text-xs text-[#64736b]">up / down</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => chooseSection("candidates")}
                        className="mt-4 inline-flex w-fit cursor-pointer items-center gap-1 text-xs font-medium text-[#0e6b48] hover:underline"
                      >
                        {pendingCount} pending review <ArrowRight className="size-3" />
                      </button>
                    </div>
                  </div>

                  {/* System Status Strip */}
                  <section data-testid="admin-chat-config" className={cn(cfCard, "overflow-hidden")}>
                    <div className="flex items-center justify-between border-b border-black/[0.07] px-4 py-3">
                      <span className="text-xs font-semibold text-[#14201b]">System status</span>
                      <span className="text-xs text-[#64736b]">Supabase + DeepSeek + Fish Audio</span>
                    </div>
                    <div className="grid divide-y divide-black/[0.06] sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
                      {[
                        { name: "Chat", detail: providers.data?.chatModel ?? "DeepSeek", ready: providers.data?.deepseek },
                        { name: "Search & Cache", detail: "BM25 + pg_trgm", ready: providers.data?.searchReady },
                        { name: "Voice", detail: providers.data?.speechModel ?? "Fish Audio", ready: providers.data?.fishAudio },
                        { name: "Supabase", detail: "DB, RBAC & Limits", ready: providers.data?.supabase },
                      ].map((svc) => (
                        <div key={svc.name} className="flex items-center justify-between gap-3 px-4 py-3">
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[#14201b]">{svc.name}</p>
                            <p className="truncate text-[11px] text-[#64736b]">{svc.detail}</p>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-[#14201b]">
                            <span
                              className={cn(
                                "size-2 rounded-full",
                                providerLoading || svc.ready === undefined
                                  ? "bg-amber-400"
                                  : svc.ready
                                    ? "bg-[#0e8a5b]"
                                    : "bg-rose-500",
                              )}
                            />
                            {providerLoading || svc.ready === undefined ? "…" : svc.ready ? "Active" : "Off"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                </>
              ) : null}

              {/* REVIEW QUEUE (Status tabs + Undo / Rollback + Cloudflare 3-step flow) */}
              {section === "candidates" ? (
                <div className="grid gap-4">
                  {/* Status filter tabs so staff can inspect & revert accidental approvals or dismissals */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: "pending", label: "Pending", count: candidateCounts.pending },
                        { id: "approved", label: "Approved", count: candidateCounts.approved },
                        { id: "merged_alias", label: "Merged", count: candidateCounts.merged_alias },
                        { id: "rejected", label: "Dismissed", count: candidateCounts.rejected },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setCandStatusTab(tab.id)}
                        className={cn(
                          "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150",
                          candStatusTab === tab.id
                            ? "border-[#0e6b48] bg-[#ebf4ef] text-[#0e3d2c]"
                            : "border-black/[0.09] bg-white text-[#55635c] hover:bg-[#f6f8f7]",
                        )}
                      >
                        {tab.label}
                        <span className="tabular-nums opacity-75">({tab.count})</span>
                      </button>
                    ))}
                  </div>

                  {visibleCandidates.length === 0 ? (
                    candStatusTab === "pending" ? (
                      <div className={cn(cfCard, "p-6")}>
                        <div className="mb-5 flex items-center justify-between">
                          <span className="text-sm font-semibold text-[#14201b]">Layer 1 improvement flow</span>
                          <span className="text-xs text-[#64736b]">0 pending · Reversible actions</span>
                        </div>
                        <div className="grid items-center gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr]">
                          {[
                            {
                              step: "1. Capture",
                              detail: "Collects recurring or upvoted Layer 2 turns (PII-scrubbed).",
                              tags: ["👍 Feedback", "Frequency"],
                            },
                            {
                              step: "2. Verify",
                              detail: "Checks groundedness against campus notes & drafts 3 languages.",
                              tags: ["Grounded", "EN / 粵 / 普"],
                            },
                            {
                              step: "3. Promote or Rollback",
                              detail: "One-click publish to Layer 1, or revert mistakes anytime from Approved / Dismissed.",
                              tags: ["$0 LLM", "1-Click Undo"],
                            },
                          ].flatMap((node, idx) => [
                            <div key={node.step} className="rounded-xl border border-black/[0.08] bg-[#fbfcfb] p-4">
                              <p className="text-sm font-semibold text-[#14201b]">{node.step}</p>
                              <p className="mt-1.5 text-xs leading-5 text-[#55635c]">{node.detail}</p>
                              <div className="mt-3 flex flex-wrap gap-1.5">
                                {node.tags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="rounded-md border border-black/[0.08] bg-white px-2 py-0.5 text-[11px] font-medium text-[#313f38]"
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            </div>,
                            ...(idx < 2
                              ? [
                                  <ArrowRight
                                    key={`arrow-${idx}`}
                                    className="mx-auto hidden size-4 text-[#9aa7a0] md:block"
                                  />,
                                ]
                              : []),
                          ])}
                        </div>
                      </div>
                    ) : (
                      <div className={cn(cfCard, "py-12 text-center text-xs text-[#64736b]")}>
                        No items in this tab.
                      </div>
                    )
                  ) : (
                    <div className="admin-stagger grid gap-3">
                      {visibleCandidates.map((item) => {
                        const activeLang = candLang[item.id] ?? "en";
                        const previewAnswer =
                          activeLang === "zh-HK"
                            ? item.answer_zh_hk
                            : activeLang === "zh-CN"
                              ? item.answer_zh_cn
                              : item.answer_en;
                        const previewQuestion =
                          activeLang === "zh-HK"
                            ? item.question_zh_hk
                            : activeLang === "zh-CN"
                              ? item.question_zh_cn
                              : item.question_en;

                        return (
                          <div key={item.id} className={cn(cfCard, "p-4")}>
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Badge
                                    variant={item.candidate_type === "alias_expansion" ? "secondary" : "default"}
                                    className="rounded-md text-[11px]"
                                  >
                                    {item.candidate_type === "alias_expansion"
                                      ? `Alias → ${item.target_faq_slug}`
                                      : item.suggested_slug}
                                  </Badge>
                                  <span className="text-xs text-[#64736b] tabular-nums">{item.occurrence_count}× asked</span>
                                  <span className="inline-flex items-center gap-1 text-xs text-[#64736b] tabular-nums">
                                    <ThumbsUp className="size-3" /> {item.positive_votes}
                                  </span>
                                  <span className="text-xs font-medium text-[#0e6b48] tabular-nums">
                                    {Math.round(item.grounded_score * 100)}% grounded
                                  </span>
                                </div>
                                <p className="mt-2 text-sm font-semibold text-[#14201b]">{previewQuestion}</p>
                              </div>
                              <div className="w-44 shrink-0">
                                <LangSegmentedControl
                                  value={activeLang}
                                  onChange={(lang) => setCandLang((prev) => ({ ...prev, [item.id]: lang }))}
                                />
                              </div>
                            </div>

                            <p className="mt-2.5 rounded-lg border border-black/[0.06] bg-[#f8faf9] px-3 py-2 text-sm leading-relaxed text-[#2b3b33]">
                              {previewAnswer}
                            </p>

                            <div className="mt-3 flex flex-wrap items-center gap-2">
                              {item.status === "pending" ? (
                                <>
                                  {item.candidate_type === "alias_expansion" && item.target_faq_slug ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      className="h-8 rounded-lg bg-[#0e6b48] text-xs hover:bg-[#0b583b]"
                                      disabled={reviewCandidate.isPending}
                                      onClick={() =>
                                        reviewCandidate.mutate({
                                          id: item.id,
                                          action: "merge_alias",
                                          targetFaqSlug: item.target_faq_slug ?? undefined,
                                        })
                                      }
                                    >
                                      <Check className="size-3.5" />
                                      Merge alias
                                    </Button>
                                  ) : null}
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant={item.candidate_type === "alias_expansion" ? "outline" : "default"}
                                    className={cn(
                                      "h-8 rounded-lg text-xs",
                                      item.candidate_type !== "alias_expansion" && "bg-[#0e6b48] hover:bg-[#0b583b]",
                                    )}
                                    disabled={reviewCandidate.isPending}
                                    onClick={() => reviewCandidate.mutate({ id: item.id, action: "approve" })}
                                  >
                                    <Check className="size-3.5" />
                                    Approve
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-8 rounded-lg border-black/[0.12] bg-white text-xs"
                                    onClick={() => openEditCandidate(item)}
                                  >
                                    <Pencil className="size-3.5" />
                                    Edit & approve
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    className="ml-auto h-8 rounded-lg text-xs text-[#64736b] hover:text-destructive"
                                    disabled={reviewCandidate.isPending}
                                    onClick={() => reviewCandidate.mutate({ id: item.id, action: "reject" })}
                                  >
                                    Dismiss
                                  </Button>
                                </>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-8 rounded-lg border-black/[0.12] bg-white text-xs"
                                  disabled={reviewCandidate.isPending}
                                  onClick={() => reviewCandidate.mutate({ id: item.id, action: "reopen" })}
                                >
                                  <RotateCcw className="size-3.5" />
                                  {item.status === "approved"
                                    ? "Revert & remove from Layer 1"
                                    : item.status === "merged_alias"
                                      ? "Revert merged aliases"
                                      : "Restore to pending"}
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : null}

              {/* SAVED ANSWERS (Cloudflare Domains Table style) */}
              {section === "faqs" ? (
                <div className="grid gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-60 flex-1">
                      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#7a8780]" />
                      <Input
                        value={faqSearch}
                        onChange={(e) => setFaqSearch(e.target.value)}
                        placeholder="Search by question, slug, or keyword…"
                        className="h-9 rounded-lg border-black/[0.12] bg-white pl-9 text-sm"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {[{ value: "all", label: "All" }, ...answerKinds].map((kind) => (
                        <button
                          key={kind.value}
                          type="button"
                          onClick={() => setFaqCategoryFilter(kind.value)}
                          className={cn(
                            "h-9 cursor-pointer rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150",
                            faqCategoryFilter === kind.value
                              ? "border-[#0e6b48] bg-[#ebf4ef] text-[#0e3d2c]"
                              : "border-black/[0.09] bg-white text-[#55635c] hover:bg-[#f6f8f7]",
                          )}
                        >
                          {kind.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className={cn(cfCard, "overflow-hidden")}>
                    <Table>
                      <TableHeader>
                        <TableRow className="border-b border-black/[0.08] bg-[#fbfcfb] hover:bg-[#fbfcfb]">
                          <TableHead className="text-xs font-medium text-[#55635c]">Answer</TableHead>
                          <TableHead className="w-28 text-xs font-medium text-[#55635c]">Type</TableHead>
                          <TableHead className="hidden w-48 text-xs font-medium text-[#55635c] md:table-cell">
                            Keywords
                          </TableHead>
                          <TableHead className="w-24 text-right text-xs font-medium text-[#55635c]">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredFaqs.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={4} className="py-10 text-center text-xs text-[#64736b]">
                              No saved answers match your search.
                            </TableCell>
                          </TableRow>
                        ) : null}
                        {filteredFaqs.map((item) => {
                          const ratio = Math.max(8, Math.round((item.aliases.length / maxAliases) * 100));
                          return (
                            <TableRow
                              key={item.slug}
                              className="cursor-pointer border-b border-black/[0.06] transition-colors hover:bg-[#f8faf9]"
                              onClick={() => openEditFaq(item)}
                            >
                              <TableCell className="max-w-md py-3">
                                <p className="truncate text-sm font-medium text-[#14201b] underline-offset-2 hover:underline">
                                  {item.question_en}
                                </p>
                                <p className="truncate text-xs text-[#7a8780]">{item.slug}</p>
                              </TableCell>
                              <TableCell>
                                <span className="inline-flex rounded-md border border-black/[0.08] bg-[#f7f9f8] px-2 py-0.5 text-xs font-medium text-[#313f38]">
                                  {kindLabel(item.category)}
                                </span>
                              </TableCell>
                              <TableCell className="hidden md:table-cell">
                                <div className="flex items-center gap-2.5">
                                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#e8eeea]">
                                    <div className="h-full rounded-full bg-[#0e6b48]" style={{ width: `${ratio}%` }} />
                                  </div>
                                  <span className="w-6 text-right text-xs text-[#55635c] tabular-nums">
                                    {item.aliases.length}
                                  </span>
                                </div>
                              </TableCell>
                              <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                                <div className="inline-flex items-center gap-0.5">
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="size-8 rounded-lg text-[#64736b] hover:text-[#14201b]"
                                    aria-label={`Edit ${item.slug}`}
                                    onClick={() => openEditFaq(item)}
                                  >
                                    <Pencil className="size-3.5" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="size-8 rounded-lg text-[#64736b] hover:text-destructive"
                                    aria-label={`Delete ${item.slug}`}
                                    onClick={() =>
                                      setDeleteRequest({
                                        title: "Delete saved answer?",
                                        description: `Remove “${item.question_en}” from Layer 1.`,
                                        run: () =>
                                          deleteResource(`/api/admin/faqs?slug=${encodeURIComponent(item.slug)}`, "admin-faqs"),
                                      })
                                    }
                                  >
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-xs text-[#7a8780] tabular-nums">
                    Showing {filteredFaqs.length === 0 ? 0 : 1}–{filteredFaqs.length} of {faqs.data?.faqs.length ?? 0}
                  </p>
                </div>
              ) : null}

              {/* DOCUMENTS */}
              {section === "knowledge" ? (
                <div className="grid gap-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#7a8780]" />
                    <Input
                      value={docSearch}
                      onChange={(e) => setDocSearch(e.target.value)}
                      placeholder="Search documents by title or URL…"
                      className="h-9 rounded-lg border-black/[0.12] bg-white pl-9 text-sm"
                    />
                  </div>

                  <div className={cn(cfCard, "overflow-hidden")}>
                    <Table>
                      <TableHeader>
                        <TableRow className="border-b border-black/[0.08] bg-[#fbfcfb] hover:bg-[#fbfcfb]">
                          <TableHead className="text-xs font-medium text-[#55635c]">Document</TableHead>
                          <TableHead className="hidden text-xs font-medium text-[#55635c] md:table-cell">Source URL</TableHead>
                          <TableHead className="w-32 text-xs font-medium text-[#55635c]">Origin</TableHead>
                          <TableHead className="w-20 text-right text-xs font-medium text-[#55635c]">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredDocs.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={4} className="py-10 text-center text-xs text-[#64736b]">
                              No documents found.
                            </TableCell>
                          </TableRow>
                        ) : null}
                        {filteredDocs.map((document) => (
                          <TableRow
                            key={`${document.bundled}-${document.sourceUrl}`}
                            className="border-b border-black/[0.06] transition-colors hover:bg-[#f8faf9]"
                          >
                            <TableCell className="py-3 text-sm font-medium text-[#14201b]">{document.title}</TableCell>
                            <TableCell className="hidden max-w-xs truncate text-xs text-[#7a8780] md:table-cell">
                              {document.sourceUrl}
                            </TableCell>
                            <TableCell>
                              <span
                                className={cn(
                                  "inline-flex rounded-md border px-2 py-0.5 text-xs font-medium",
                                  document.bundled
                                    ? "border-black/[0.08] bg-[#f7f9f8] text-[#55635c]"
                                    : "border-[#0e6b48]/25 bg-[#ebf4ef] text-[#0e3d2c]",
                                )}
                              >
                                {document.bundled ? "Built-in" : `${document.chunks} chunks`}
                              </span>
                            </TableCell>
                            <TableCell className="text-right">
                              {document.bundled ? (
                                <span className="text-xs text-[#9aa7a0]">—</span>
                              ) : (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="size-8 rounded-lg text-[#64736b] hover:text-destructive"
                                  aria-label={`Delete ${document.title}`}
                                  onClick={() =>
                                    setDeleteRequest({
                                      title: "Delete document?",
                                      description: `Remove “${document.title}” from search.`,
                                      run: () =>
                                        deleteResource(
                                          `/api/ingest?sourceUrl=${encodeURIComponent(document.sourceUrl)}`,
                                          "documents",
                                        ),
                                    })
                                  }
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-xs text-[#7a8780] tabular-nums">
                    Showing {filteredDocs.length === 0 ? 0 : 1}–{filteredDocs.length} of {documents.data?.documents.length ?? 0}
                  </p>
                </div>
              ) : null}

              {/* CHARACTER */}
              {section === "models" ? (
                <div className="grid gap-3">
                  <div className={cn(cfCard, "overflow-hidden")}>
                    <Table>
                      <TableHeader>
                        <TableRow className="border-b border-black/[0.08] bg-[#fbfcfb] hover:bg-[#fbfcfb]">
                          <TableHead className="text-xs font-medium text-[#55635c]">Pack name</TableHead>
                          <TableHead className="w-28 text-xs font-medium text-[#55635c]">Status</TableHead>
                          <TableHead className="w-28 text-xs font-medium text-[#55635c]">Size</TableHead>
                          <TableHead className="w-36 text-right text-xs font-medium text-[#55635c]">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(models.data?.models.length ?? 0) === 0 ? (
                          <TableRow>
                            <TableCell colSpan={4} className="py-10 text-center text-xs text-[#64736b]">
                              No character packs uploaded yet.
                            </TableCell>
                          </TableRow>
                        ) : null}
                        {models.data?.models.map((item) => (
                          <TableRow key={item.id} className="border-b border-black/[0.06] transition-colors hover:bg-[#f8faf9]">
                            <TableCell className="py-3 text-sm font-medium text-[#14201b]">{item.name}</TableCell>
                            <TableCell>
                              {item.is_active ? (
                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0e6b48]">
                                  <Check className="size-3.5" /> Active
                                </span>
                              ) : (
                                <span className="text-xs text-[#7a8780]">Standby</span>
                              )}
                            </TableCell>
                            <TableCell className="text-xs text-[#55635c] tabular-nums">
                              {(item.size_bytes / (1024 * 1024)).toFixed(1)} MB
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="inline-flex items-center gap-1">
                                {item.is_active ? null : (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 rounded-md border-black/[0.12] bg-white px-2.5 text-xs"
                                    onClick={async () => {
                                      const response = await fetch("/api/admin/models", {
                                        method: "PATCH",
                                        headers: { "Content-Type": "application/json" },
                                        body: JSON.stringify({ id: item.id }),
                                      });
                                      if (!response.ok) {
                                        toast.error("Could not activate character.");
                                        return;
                                      }
                                      toast.success("Character activated.");
                                      void client.invalidateQueries({ queryKey: ["admin-models"] });
                                    }}
                                  >
                                    Activate
                                  </Button>
                                )}
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="size-8 rounded-lg text-[#64736b] hover:text-destructive"
                                  aria-label={`Delete ${item.name}`}
                                  onClick={() =>
                                    setDeleteRequest({
                                      title: "Delete character?",
                                      description: `Remove “${item.name}” from storage.`,
                                      run: () =>
                                        deleteResource(`/api/admin/models?id=${encodeURIComponent(item.id)}`, "admin-models"),
                                    })
                                  }
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              ) : null}

              {/* VOICES */}
              {section === "voices" ? <VoicesScreen embedded /> : null}

              {/* STAFF */}
              {section === "admins" ? (
                <div className="grid gap-3">
                  <form
                    className={cn(cfCard, "grid gap-2.5 p-3.5 sm:grid-cols-[1fr_9rem_auto] sm:items-center")}
                    onSubmit={(event) => {
                      event.preventDefault();
                      addStaff.mutate({ email: newAdminEmail.trim(), role: newAdminRole });
                    }}
                  >
                    <Input
                      type="email"
                      value={newAdminEmail}
                      onChange={(event) => setNewAdminEmail(event.target.value)}
                      placeholder="staff@hku.hk"
                      required
                      className="h-9 rounded-lg border-black/[0.12]"
                    />
                    <Select value={newAdminRole} onValueChange={(value) => setNewAdminRole(value as AdminRole)}>
                      <SelectTrigger className="h-9 rounded-lg border-black/[0.12]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="admin">Admin</SelectItem>
                        <SelectItem value="editor">Editor</SelectItem>
                        <SelectItem value="owner">Owner</SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={addStaff.isPending}
                      className="h-9 rounded-lg bg-[#0e6b48] text-xs font-medium hover:bg-[#0b583b]"
                    >
                      <Plus className="size-3.5" />
                      Add staff
                    </Button>
                  </form>

                  <div className={cn(cfCard, "overflow-hidden")}>
                    <Table>
                      <TableHeader>
                        <TableRow className="border-b border-black/[0.08] bg-[#fbfcfb] hover:bg-[#fbfcfb]">
                          <TableHead className="text-xs font-medium text-[#55635c]">Email</TableHead>
                          <TableHead className="w-28 text-xs font-medium text-[#55635c]">Role</TableHead>
                          <TableHead className="hidden w-32 text-xs font-medium text-[#55635c] sm:table-cell">Status</TableHead>
                          <TableHead className="w-20 text-right text-xs font-medium text-[#55635c]">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(staff.data?.admins.length ?? 0) === 0 ? (
                          <TableRow>
                            <TableCell colSpan={4} className="py-10 text-center text-xs text-[#64736b]">
                              No staff configured.
                            </TableCell>
                          </TableRow>
                        ) : null}
                        {staff.data?.admins.map((member) => {
                          const isSelf = member.email.toLowerCase() === staff.data?.currentEmail?.toLowerCase();
                          return (
                            <TableRow key={member.id} className="border-b border-black/[0.06] transition-colors hover:bg-[#f8faf9]">
                              <TableCell className="py-3 text-sm font-medium text-[#14201b]">
                                {member.email}
                                {isSelf ? (
                                  <span className="ml-2 rounded border border-black/[0.08] bg-[#f7f9f8] px-1.5 py-0.5 text-[10px] font-medium text-[#55635c]">
                                    You
                                  </span>
                                ) : null}
                              </TableCell>
                              <TableCell>
                                <span
                                  className={cn(
                                    "inline-flex rounded-md border px-2 py-0.5 text-xs font-medium capitalize",
                                    member.role === "owner"
                                      ? "border-[#0e6b48]/25 bg-[#ebf4ef] text-[#0e3d2c]"
                                      : "border-black/[0.08] bg-[#f7f9f8] text-[#55635c]",
                                  )}
                                >
                                  {member.role}
                                </span>
                              </TableCell>
                              <TableCell className="hidden text-xs text-[#55635c] sm:table-cell">
                                {member.user_id ? (
                                  <span className="inline-flex items-center gap-1 text-[#0e6b48]">
                                    <Check className="size-3.5" /> Active
                                  </span>
                                ) : (
                                  "Pending"
                                )}
                              </TableCell>
                              <TableCell className="text-right">
                                {isSelf ? (
                                  <span className="text-xs text-[#9aa7a0]">—</span>
                                ) : (
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="size-8 rounded-lg text-[#64736b] hover:text-destructive"
                                    aria-label={`Remove ${member.email}`}
                                    onClick={() =>
                                      setDeleteRequest({
                                        title: "Revoke access?",
                                        description: `${member.email} will lose /admin access.`,
                                        run: () =>
                                          deleteResource(`/api/admin/admins?id=${encodeURIComponent(member.id)}`, "admin-staff"),
                                      })
                                    }
                                  >
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </main>
      </div>

      {/* ⌘K Quick Search Command Palette */}
      <Dialog
        open={cmdOpen}
        onOpenChange={(open) => {
          setCmdOpen(open);
          if (!open) setCmdQuery("");
        }}
      >
        <DialogContent className="gap-0 overflow-hidden rounded-xl border-black/[0.12] p-0 sm:max-w-lg">
          <DialogHeader className="sr-only">
            <DialogTitle>Quick search</DialogTitle>
          </DialogHeader>
          <div className="flex items-center gap-2 border-b border-black/[0.08] px-3.5 py-2.5">
            <Search className="size-4 text-[#7a8780]" />
            <input
              autoFocus
              value={cmdQuery}
              onChange={(e) => setCmdQuery(e.target.value)}
              placeholder="Jump to page, search saved answers, or run action…"
              className="w-full bg-transparent text-sm outline-none placeholder:text-[#86948c]"
            />
          </div>
          <div className="max-h-80 overflow-y-auto p-2">
            <p className="px-2 py-1 text-[11px] font-medium text-[#7a8780]">Navigation</p>
            {cmdMatches.nav.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    chooseSection(item.id);
                    setCmdOpen(false);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm text-[#14201b] transition-colors hover:bg-[#f2f6f4]"
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="size-4 text-[#64736b]" />
                    {item.label}
                  </span>
                  <span className="text-xs text-[#86948c]">{item.group}</span>
                </button>
              );
            })}

            <p className="mt-2 px-2 py-1 text-[11px] font-medium text-[#7a8780]">Quick actions</p>
            {[
              { label: "New saved answer", run: () => { chooseSection("faqs"); openNewFaq(); } },
              { label: "New document", run: () => { chooseSection("knowledge"); setDocModalOpen(true); } },
              { label: "Upload Live2D .zip", run: () => { chooseSection("models"); setModelModalOpen(true); } },
              { label: "Scan chats for review queue", run: () => { chooseSection("candidates"); scanCandidates.mutate(); } },
            ].map((action) => (
              <button
                key={action.label}
                type="button"
                onClick={() => {
                  setCmdOpen(false);
                  action.run();
                }}
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-[#14201b] transition-colors hover:bg-[#f2f6f4]"
              >
                <Plus className="size-4 text-[#0e6b48]" />
                {action.label}
              </button>
            ))}

            {cmdMatches.faqHits.length > 0 ? (
              <>
                <p className="mt-2 px-2 py-1 text-[11px] font-medium text-[#7a8780]">Saved answers</p>
                {cmdMatches.faqHits.map((faq) => (
                  <button
                    key={faq.slug}
                    type="button"
                    onClick={() => {
                      setCmdOpen(false);
                      chooseSection("faqs");
                      openEditFaq(faq);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm text-[#14201b] transition-colors hover:bg-[#f2f6f4]"
                  >
                    <span className="truncate">{faq.question_en}</span>
                    <span className="ml-2 shrink-0 text-xs text-[#86948c]">Edit</span>
                  </button>
                ))}
              </>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      {/* Add / Edit / Promote FAQ Modal */}
      <Dialog open={faqEditorOpen} onOpenChange={setFaqEditorOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-xl sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">
              {faqForm.mode === "edit"
                ? "Edit saved answer"
                : faqForm.mode === "promote"
                  ? "Edit & promote to Layer 1"
                  : "New saved answer"}
            </DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              saveFaq.mutate({ form: faqForm });
            }}
          >
            <LangSegmentedControl value={faqLangTab} onChange={setFaqLangTab} />

            {faqLangTab === "en" ? (
              <div className="admin-enter grid gap-3">
                <div className="grid gap-1.5">
                  <Label className="text-xs font-medium text-[#4a5850]">Question (English)</Label>
                  <Input
                    value={faqForm.question_en}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFaqForm((prev) => ({
                        ...prev,
                        question_en: val,
                        slug: !slugTouched && prev.mode === "create" ? toSlug(val) : prev.slug,
                      }));
                    }}
                    placeholder="Where is the Main Library?"
                    required
                    className="h-9 rounded-lg border-black/[0.14]"
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs font-medium text-[#4a5850]">Spoken answer (English)</Label>
                  <Textarea
                    value={faqForm.answer_en}
                    onChange={(e) => setFaqForm((prev) => ({ ...prev, answer_en: e.target.value }))}
                    placeholder="Short, natural spoken reply…"
                    required
                    className="min-h-24 rounded-lg border-black/[0.14]"
                  />
                </div>
              </div>
            ) : null}

            {faqLangTab === "zh-HK" ? (
              <div className="admin-enter grid gap-3">
                <div className="grid gap-1.5">
                  <Label className="text-xs font-medium text-[#4a5850]">Question (粵語 / 繁體)</Label>
                  <Input
                    value={faqForm.question_zh_hk}
                    onChange={(e) => setFaqForm((prev) => ({ ...prev, question_zh_hk: e.target.value }))}
                    placeholder="總圖書館喺邊度？"
                    className="h-9 rounded-lg border-black/[0.14]"
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs font-medium text-[#4a5850]">Spoken answer (粵語 / 繁體)</Label>
                  <Textarea
                    value={faqForm.answer_zh_hk}
                    onChange={(e) => setFaqForm((prev) => ({ ...prev, answer_zh_hk: e.target.value }))}
                    placeholder="自然粵語回覆…"
                    className="min-h-24 rounded-lg border-black/[0.14]"
                  />
                </div>
              </div>
            ) : null}

            {faqLangTab === "zh-CN" ? (
              <div className="admin-enter grid gap-3">
                <div className="grid gap-1.5">
                  <Label className="text-xs font-medium text-[#4a5850]">Question (普通话 / 简体)</Label>
                  <Input
                    value={faqForm.question_zh_cn}
                    onChange={(e) => setFaqForm((prev) => ({ ...prev, question_zh_cn: e.target.value }))}
                    placeholder="总图书馆在哪里？"
                    className="h-9 rounded-lg border-black/[0.14]"
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs font-medium text-[#4a5850]">Spoken answer (普通话 / 简体)</Label>
                  <Textarea
                    value={faqForm.answer_zh_cn}
                    onChange={(e) => setFaqForm((prev) => ({ ...prev, answer_zh_cn: e.target.value }))}
                    placeholder="自然普通话回复…"
                    className="min-h-24 rounded-lg border-black/[0.14]"
                  />
                </div>
              </div>
            ) : null}

            <div className="grid gap-1.5">
              <Label className="text-xs font-medium text-[#4a5850]">Match keywords</Label>
              <AliasChipInput
                aliases={faqForm.aliases}
                onChange={(aliases) => setFaqForm((prev) => ({ ...prev, aliases }))}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="grid gap-1.5">
                <Label className="text-xs font-medium text-[#4a5850]">ID</Label>
                <Input
                  value={faqForm.slug}
                  disabled={faqForm.mode === "edit"}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setFaqForm((prev) => ({ ...prev, slug: e.target.value }));
                  }}
                  placeholder="main-library"
                  required
                  className="h-9 rounded-lg border-black/[0.14] text-xs"
                />
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs font-medium text-[#4a5850]">Type</Label>
                <Select
                  value={faqForm.category}
                  onValueChange={(value) => setFaqForm((prev) => ({ ...prev, category: value as CampusFaq["category"] }))}
                >
                  <SelectTrigger className="h-9 rounded-lg border-black/[0.14]">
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
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs font-medium text-[#4a5850]">Mood</Label>
                <Select
                  value={faqForm.emotion}
                  onValueChange={(value) => setFaqForm((prev) => ({ ...prev, emotion: value as CampusFaq["emotion"] }))}
                >
                  <SelectTrigger className="h-9 rounded-lg border-black/[0.14]">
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
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" className="rounded-lg border-black/[0.12]" onClick={() => setFaqEditorOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveFaq.isPending} className="rounded-lg bg-[#0e6b48] hover:bg-[#0b583b]">
                {saveFaq.isPending ? "Saving…" : faqForm.mode === "promote" ? "Save & promote" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* New Document Modal */}
      <Dialog open={docModalOpen} onOpenChange={setDocModalOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-xl sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">Add document</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-3.5"
            onSubmit={(event) => {
              event.preventDefault();
              ingest.mutate({ title: docTitle, sourceUrl: docUrl, markdown: docMarkdown, locale: docLocale });
            }}
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="grid gap-1.5 sm:col-span-2">
                <Label className="text-xs font-medium text-[#4a5850]">Title</Label>
                <Input
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="Campus shuttle schedule"
                  required
                  className="h-9 rounded-lg border-black/[0.14]"
                />
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs font-medium text-[#4a5850]">Language</Label>
                <Select value={docLocale} onValueChange={(v) => setDocLocale(v as LangTab)}>
                  <SelectTrigger className="h-9 rounded-lg border-black/[0.14]">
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
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label className="text-xs font-medium text-[#4a5850]">Source URL</Label>
              <Input
                value={docUrl}
                onChange={(e) => setDocUrl(e.target.value)}
                placeholder="https://www.hku.hk/..."
                required
                className="h-9 rounded-lg border-black/[0.14]"
              />
            </div>
            <div className="grid gap-1.5">
              <Label className="text-xs font-medium text-[#4a5850]">Markdown content</Label>
              <Textarea
                value={docMarkdown}
                onChange={(e) => setDocMarkdown(e.target.value)}
                placeholder="# Section&#10;&#10;Paste campus notes here…"
                required
                className="min-h-40 rounded-lg border-black/[0.14]"
              />
            </div>
            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" className="rounded-lg border-black/[0.12]" onClick={() => setDocModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={ingest.isPending} className="rounded-lg bg-[#0e6b48] hover:bg-[#0b583b]">
                {ingest.isPending ? "Saving…" : "Save document"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Upload Character Modal */}
      <Dialog open={modelModalOpen} onOpenChange={setModelModalOpen}>
        <DialogContent className="rounded-xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">Upload Live2D character</DialogTitle>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={(e) => void handleModelUpload(e)}>
            <div className="grid gap-1.5">
              <Label className="text-xs font-medium text-[#4a5850]">Pack name</Label>
              <Input
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                placeholder="HKU Guide"
                className="h-9 rounded-lg border-black/[0.14]"
              />
            </div>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) setSelectedZip(dropped);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center transition-colors duration-150",
                dragActive
                  ? "border-[#0e6b48] bg-[#ebf4ef]"
                  : "border-black/20 bg-[#fafafa] hover:border-[#0e6b48]/60 hover:bg-[#f5faf7]",
              )}
            >
              <Upload className="size-5 text-[#0e6b48]" />
              <p className="text-sm font-medium text-[#14201b]">
                {selectedZip ? selectedZip.name : "Drop .zip pack or click to browse"}
              </p>
              <p className="text-xs text-[#64736b]">
                {selectedZip ? `${(selectedZip.size / (1024 * 1024)).toFixed(1)} MB` : "Max 50 MB · Cubism 4 .model3.json"}
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,application/zip"
                className="hidden"
                onChange={(e) => setSelectedZip(e.target.files?.[0] ?? null)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" className="rounded-lg border-black/[0.12]" onClick={() => setModelModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={uploadingModel || !selectedZip}
                className="rounded-lg bg-[#0e6b48] hover:bg-[#0b583b]"
              >
                {uploadingModel ? "Uploading…" : "Upload & activate"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog
        open={deleteRequest !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteRequest(null);
        }}
      >
        <DialogContent className="rounded-xl sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">{deleteRequest?.title ?? "Confirm delete"}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-[#55635c]">{deleteRequest?.description}</p>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="rounded-lg border-black/[0.12]"
              onClick={() => setDeleteRequest(null)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="rounded-lg"
              onClick={() => void confirmDelete()}
              disabled={deleting}
              data-testid="confirm-delete"
            >
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

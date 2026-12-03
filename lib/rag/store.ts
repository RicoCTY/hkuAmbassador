import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Passage } from "@/lib/prompt";
import type { AvatarMood, CampusFaq, QuickLink } from "@/lib/rag/corpus";

export type StoredChunk = Passage & {
  embedding: number[] | null;
};

export type DocumentSummary = {
  sourceUrl: string;
  title: string;
  chunks: number;
};

export type FaqMatchRow = CampusFaq & {
  id: string;
  vector_score: number;
  lexical_score: number;
  hybrid_score: number;
};

export type Live2DModelRecord = {
  id: string;
  name: string;
  storage_key: string;
  public_url: string;
  size_bytes: number;
  is_active: boolean;
  created_at: string;
};

export type UsageLogInput = {
  routeTier: "client_faq" | "db_faq" | "llm_rag" | "extractive";
  language: string;
  latencyMs: number;
  ttsChars?: number;
  matchedFaqId?: string | null;
};

export type UsageStats = {
  totalQueries: number;
  faqHitRate: number;
  avgLatencyMs: number;
  byTier: Record<string, number>;
  byLanguage: Record<string, number>;
  totalTtsChars: number;
  recentLogs: {
    id: string;
    route_tier: string;
    language: string;
    latency_ms: number;
    tts_chars: number;
    created_at: string;
  }[];
};

export interface VectorStore {
  upsert(chunks: StoredChunk[]): Promise<void>;
  queryHybrid(queryText: string, embedding: number[] | null, limit: number): Promise<Passage[]>;
  matchFaqsHybrid(queryText: string, embedding: number[] | null, limit: number): Promise<FaqMatchRow[]>;
  list(): Promise<DocumentSummary[]>;
  remove(sourceUrl: string): Promise<void>;
  allPassages(): Promise<Passage[]>;
}

let supabase: SupabaseClient | null = null;

export function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  supabase ??= createClient(url, key, { auth: { persistSession: false } });
  return supabase;
}

function group(rows: { source_url: string; title: string }[]): DocumentSummary[] {
  const map = new Map<string, DocumentSummary>();
  for (const row of rows) {
    const current = map.get(row.source_url) ?? { sourceUrl: row.source_url, title: row.title, chunks: 0 };
    current.chunks += 1;
    map.set(row.source_url, current);
  }
  return [...map.values()];
}

function audioVersionFrom(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const version = (value as { version?: unknown }).version;
  return typeof version === "string" && version ? version : null;
}

function normalizeFaqRow(row: Record<string, unknown>): FaqMatchRow {
  return {
    id: String(row.id ?? ""),
    slug: String(row.slug ?? ""),
    category: (row.category as CampusFaq["category"]) ?? "faq",
    aliases: Array.isArray(row.aliases) ? row.aliases.map(String) : [],
    question_en: String(row.question_en ?? ""),
    question_zh_hk: String(row.question_zh_hk ?? ""),
    question_zh_cn: String(row.question_zh_cn ?? ""),
    answer_en: String(row.answer_en ?? ""),
    answer_zh_hk: String(row.answer_zh_hk ?? ""),
    answer_zh_cn: String(row.answer_zh_cn ?? ""),
    links: Array.isArray(row.links) ? (row.links as QuickLink[]) : [],
    emotion: (row.emotion as AvatarMood) ?? "happy",
    motion: row.motion ? String(row.motion) : null,
    audioVersion: audioVersionFrom(row.audio),
    vector_score: Number(row.vector_score ?? 0),
    lexical_score: Number(row.lexical_score ?? 0),
    hybrid_score: Number(row.hybrid_score ?? 0),
  };
}

export function supabaseStore(): VectorStore | null {
  const client = getSupabaseAdmin();
  if (!client) return null;

  return {
    async upsert(chunks) {
      const sourceUrls = [...new Set(chunks.map((chunk) => chunk.sourceUrl))];
      if (sourceUrls.length) {
        const { error } = await client.from("knowledge_chunks").delete().in("source_url", sourceUrls);
        if (error) throw new Error(error.message);
      }
      const rows = chunks.map((chunk) => ({
        source_url: chunk.sourceUrl,
        title: chunk.title,
        content: chunk.content,
        locale: chunk.locale ?? null,
        embedding: chunk.embedding,
      }));
      const { error } = await client.from("knowledge_chunks").insert(rows);
      if (error) throw new Error(error.message);
    },
    async queryHybrid(queryText, embedding, limit) {
      const { data, error } = await client.rpc("match_knowledge_hybrid", {
        query_text: queryText,
        query_embedding: embedding,
        match_count: limit,
      });
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as {
        title: string;
        source_url: string;
        content: string;
        locale: string | null;
        similarity: number;
      }[];
      // Hybrid score is 0.75 * cosine + 0.25 * trigram. Drop weak neighbours when a vector exists.
      const relevant = embedding ? rows.filter((row) => row.similarity >= 0.4) : rows;
      return relevant.map((row) => ({
        title: row.title,
        sourceUrl: row.source_url,
        content: row.content,
        locale: row.locale,
      }));
    },
    async matchFaqsHybrid(queryText, embedding, limit) {
      const { data, error } = await client.rpc("match_faqs_hybrid", {
        query_text: queryText,
        query_embedding: embedding,
        match_count: limit,
      });
      if (error) throw new Error(error.message);
      return ((data ?? []) as Record<string, unknown>[]).map(normalizeFaqRow);
    },
    async list() {
      const { data, error } = await client.from("knowledge_chunks").select("source_url,title");
      if (error) throw new Error(error.message);
      return group((data ?? []) as { source_url: string; title: string }[]);
    },
    async remove(sourceUrl) {
      const { error } = await client.from("knowledge_chunks").delete().eq("source_url", sourceUrl);
      if (error) throw new Error(error.message);
    },
    async allPassages() {
      const { data, error } = await client.from("knowledge_chunks").select("title,source_url,content,locale").limit(500);
      if (error) throw new Error(error.message);
      return ((data ?? []) as { title: string; source_url: string; content: string; locale: string | null }[]).map(
        (row) => ({
          title: row.title,
          sourceUrl: row.source_url,
          content: row.content,
          locale: row.locale,
        }),
      );
    },
  };
}

export function activeVectorStore() {
  return supabaseStore();
}

export async function getFaqAudioVersion(slug: string) {
  const client = getSupabaseAdmin();
  if (!client) return null;
  const { data } = await client.from("campus_faqs").select("audio").eq("slug", slug).maybeSingle();
  return audioVersionFrom(data?.audio);
}

export async function listRemoteFaqs(): Promise<CampusFaq[]> {
  const client = getSupabaseAdmin();
  if (!client) return [];
  const { data, error } = await client
    .from("campus_faqs")
    .select(
      "id,slug,category,aliases,question_en,question_zh_hk,question_zh_cn,answer_en,answer_zh_hk,answer_zh_cn,links,emotion,motion,audio",
    )
    .order("updated_at", { ascending: false });
  if (error) return [];
  return ((data ?? []) as Record<string, unknown>[]).map(normalizeFaqRow);
}

export async function upsertRemoteFaq(faq: CampusFaq, embedding: number[] | null) {
  const client = getSupabaseAdmin();
  if (!client) throw new Error("Supabase is not configured.");
  const { data, error } = await client
    .from("campus_faqs")
    .upsert(
      {
        slug: faq.slug,
        category: faq.category,
        aliases: faq.aliases,
        question_en: faq.question_en,
        question_zh_hk: faq.question_zh_hk,
        question_zh_cn: faq.question_zh_cn,
        answer_en: faq.answer_en,
        answer_zh_hk: faq.answer_zh_hk,
        answer_zh_cn: faq.answer_zh_cn,
        links: faq.links,
        emotion: faq.emotion,
        motion: faq.motion ?? null,
        embedding,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "slug" },
    )
    .select("id,slug")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteRemoteFaq(slug: string) {
  const client = getSupabaseAdmin();
  if (!client) throw new Error("Supabase is not configured.");
  const { error } = await client.from("campus_faqs").delete().eq("slug", slug);
  if (error) throw new Error(error.message);
}

export async function listLive2DModels(): Promise<Live2DModelRecord[]> {
  const client = getSupabaseAdmin();
  if (!client) return [];
  const { data, error } = await client
    .from("live2d_models")
    .select("id,name,storage_key,public_url,size_bytes,is_active,created_at")
    .order("created_at", { ascending: false });
  if (error) return [];
  return (data ?? []) as Live2DModelRecord[];
}

export async function getActiveLive2DModel(): Promise<Live2DModelRecord | null> {
  const client = getSupabaseAdmin();
  if (!client) return null;
  const { data, error } = await client
    .from("live2d_models")
    .select("id,name,storage_key,public_url,size_bytes,is_active,created_at")
    .eq("is_active", true)
    .maybeSingle();
  if (error || !data) return null;
  return data as Live2DModelRecord;
}

export async function setActiveLive2DModel(id: string) {
  const client = getSupabaseAdmin();
  if (!client) throw new Error("Supabase is not configured.");
  await client.from("live2d_models").update({ is_active: false }).eq("is_active", true);
  const { error } = await client.from("live2d_models").update({ is_active: true }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function pruneUsageLogs() {
  const client = getSupabaseAdmin();
  if (!client) return;
  const cutoff = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  await client.from("usage_logs").delete().lt("created_at", cutoff);
  const { data } = await client
    .from("usage_logs")
    .select("created_at")
    .order("created_at", { ascending: false })
    .range(1999, 1999);
  const boundary = data?.[0]?.created_at;
  if (boundary) await client.from("usage_logs").delete().lt("created_at", boundary);
}

export async function recordUsageLog(input: UsageLogInput) {
  const client = getSupabaseAdmin();
  if (!client) return;
  await client
    .from("usage_logs")
    .insert({
      route_tier: input.routeTier,
      language: input.language,
      latency_ms: Math.max(0, Math.round(input.latencyMs)),
      tts_chars: Math.max(0, Math.round(input.ttsChars ?? 0)),
      matched_faq_id: input.matchedFaqId ?? null,
    })
    .then(() => undefined, () => undefined);
}

export async function getUsageStats(): Promise<UsageStats> {
  const empty: UsageStats = {
    totalQueries: 0,
    faqHitRate: 0,
    avgLatencyMs: 0,
    byTier: {},
    byLanguage: {},
    totalTtsChars: 0,
    recentLogs: [],
  };
  const client = getSupabaseAdmin();
  if (!client) return empty;
  const { data, error } = await client
    .from("usage_logs")
    .select("id,route_tier,language,latency_ms,tts_chars,created_at")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error || !data) return empty;

  const rows = data as UsageStats["recentLogs"];
  if (rows.length === 0) return empty;

  const byTier: Record<string, number> = {};
  const byLanguage: Record<string, number> = {};
  let latencySum = 0;
  let totalTtsChars = 0;
  let faqHits = 0;

  for (const row of rows) {
    byTier[row.route_tier] = (byTier[row.route_tier] ?? 0) + 1;
    byLanguage[row.language] = (byLanguage[row.language] ?? 0) + 1;
    latencySum += row.latency_ms;
    totalTtsChars += row.tts_chars;
    if (row.route_tier === "client_faq" || row.route_tier === "db_faq") faqHits += 1;
  }

  return {
    totalQueries: rows.length,
    faqHitRate: Math.round((faqHits / rows.length) * 100),
    avgLatencyMs: Math.round(latencySum / rows.length),
    byTier,
    byLanguage,
    totalTtsChars,
    recentLogs: rows.slice(0, 20),
  };
}

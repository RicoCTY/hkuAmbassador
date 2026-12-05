import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ReplyLanguage } from "@/lib/language";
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

export type RouteTier = "client_faq" | "db_faq" | "semantic_cache" | "llm_rag" | "extractive";

export type UsageLogInput = {
  routeTier: RouteTier;
  language: string;
  latencyMs: number;
  ttftMs?: number;
  promptTokens?: number;
  completionTokens?: number;
  ttsChars?: number;
  matchedFaqId?: string | null;
};

export type UsageSeriesPoint = {
  label: string;
  timestamp: string;
  queries: number;
  instantHits: number;
  avgLatencyMs: number;
  avgTtftMs: number;
};

export type StatsRange = "6h" | "24h" | "7d" | "30d";

export type UsageStats = {
  range: StatsRange;
  totalQueries: number;
  faqHitRate: number;
  semanticCacheHits: number;
  avgLatencyMs: number;
  avgTtftMs: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  positiveVotes: number;
  negativeVotes: number;
  pendingCandidates: number;
  byTier: Record<string, number>;
  byLanguage: Record<string, number>;
  totalTtsChars: number;
  timeSeries: UsageSeriesPoint[];
  recentLogs: {
    id: string;
    route_tier: string;
    language: string;
    latency_ms: number;
    ttft_ms?: number;
    tts_chars: number;
    created_at: string;
  }[];
};

export type SemanticCacheHit = {
  id: string;
  query_text: string;
  reply: string;
  links: QuickLink[];
  mood: AvatarMood;
  similarity: number;
};

export type ChatInteractionInput = {
  id?: string;
  requestId?: string;
  routeTier: RouteTier;
  language: ReplyLanguage;
  queryText: string;
  standaloneQuery?: string | null;
  replyText: string;
  matchedFaqId?: string | null;
  retrievedSources?: { title: string; sourceUrl: string }[];
  ttftMs?: number;
  latencyMs?: number;
  promptTokens?: number;
  completionTokens?: number;
};

export type ChatInteractionRow = {
  id: string;
  route_tier: string;
  language: string;
  query_text: string;
  standalone_query: string | null;
  reply_text: string;
  matched_faq_id: string | null;
  retrieved_sources: { title: string; sourceUrl: string }[];
  feedback: number | null;
  feedback_note: string | null;
  created_at: string;
};

export type FaqCandidateRecord = {
  id: string;
  status: "pending" | "approved" | "rejected" | "merged_alias";
  candidate_type: "new_faq" | "alias_expansion";
  target_faq_slug: string | null;
  sample_queries: string[];
  occurrence_count: number;
  positive_votes: number;
  negative_votes: number;
  grounded_score: number;
  grounded_reason: string | null;
  suggested_slug: string;
  category: CampusFaq["category"];
  aliases: string[];
  question_en: string;
  question_zh_hk: string;
  question_zh_cn: string;
  answer_en: string;
  answer_zh_hk: string;
  answer_zh_cn: string;
  links: QuickLink[];
  emotion: AvatarMood;
  source_interaction_ids: string[];
  created_at: string;
  updated_at: string;
};

export interface VectorStore {
  upsert(chunks: StoredChunk[]): Promise<void>;
  queryHybrid(queryText: string, embedding: number[] | null, limit: number): Promise<Passage[]>;
  matchFaqsHybrid(queryText: string, embedding: number[] | null, limit: number): Promise<FaqMatchRow[]>;
  list(): Promise<DocumentSummary[]>;
  remove(sourceUrl: string): Promise<void>;
  allPassages(): Promise<Passage[]>;
}

const PASSAGES_CACHE_TTL_MS = 60_000;
const FAQ_VERSION_CACHE_TTL_MS = 5 * 60_000;

let supabase: SupabaseClient | null = null;
let cachedRemotePassages: { data: Passage[]; expiresAt: number } | null = null;
const cachedFaqAudioVersions = new Map<string, { version: string | null; expiresAt: number }>();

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
      cachedRemotePassages = null;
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
      const relevant = embedding ? rows.filter((row) => row.similarity >= 0.32) : rows;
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
      cachedRemotePassages = null;
    },
    async allPassages() {
      const now = Date.now();
      if (cachedRemotePassages && cachedRemotePassages.expiresAt > now) {
        return cachedRemotePassages.data;
      }
      const { data, error } = await client.from("knowledge_chunks").select("title,source_url,content,locale").limit(500);
      if (error) throw new Error(error.message);
      const passages = ((data ?? []) as { title: string; source_url: string; content: string; locale: string | null }[]).map(
        (row) => ({
          title: row.title,
          sourceUrl: row.source_url,
          content: row.content,
          locale: row.locale,
        }),
      );
      cachedRemotePassages = { data: passages, expiresAt: now + PASSAGES_CACHE_TTL_MS };
      return passages;
    },
  };
}

export function activeVectorStore() {
  return supabaseStore();
}

export async function getFaqAudioVersion(slug: string) {
  const now = Date.now();
  const cached = cachedFaqAudioVersions.get(slug);
  if (cached && cached.expiresAt > now) return cached.version;

  const client = getSupabaseAdmin();
  if (!client) return null;
  const { data } = await client.from("campus_faqs").select("audio").eq("slug", slug).maybeSingle();
  const version = audioVersionFrom(data?.audio);
  cachedFaqAudioVersions.set(slug, { version, expiresAt: now + FAQ_VERSION_CACHE_TTL_MS });
  return version;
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

export async function getRemoteFaqBySlug(slug: string): Promise<FaqMatchRow | null> {
  const client = getSupabaseAdmin();
  if (!client) return null;
  const { data, error } = await client
    .from("campus_faqs")
    .select(
      "id,slug,category,aliases,question_en,question_zh_hk,question_zh_cn,answer_en,answer_zh_hk,answer_zh_cn,links,emotion,motion,audio",
    )
    .eq("slug", slug)
    .maybeSingle();
  if (error || !data) return null;
  return normalizeFaqRow(data as Record<string, unknown>);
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

// --- Layer 1.5 Semantic Cache ---

export async function lookupSemanticCache(input: {
  normalizedQuery: string;
  language: ReplyLanguage;
  embedding: number[] | null;
  minSimilarity?: number;
}): Promise<SemanticCacheHit | null> {
  const client = getSupabaseAdmin();
  if (!client) return null;

  // 1. Exact normalized match (zero vector math needed)
  try {
    const { data: exact } = await client
      .from("semantic_cache")
      .select("id,query_text,reply,links,mood")
      .eq("language", input.language)
      .eq("normalized_query", input.normalizedQuery)
      .eq("grounded", true)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (exact) {
      return {
        id: String(exact.id),
        query_text: String(exact.query_text),
        reply: String(exact.reply),
        links: Array.isArray(exact.links) ? (exact.links as QuickLink[]) : [],
        mood: (exact.mood as AvatarMood) ?? "happy",
        similarity: 1.0,
      };
    }

    // 2. Fuzzy pg_trgm match (works with zero embedding API key!)
    if (input.normalizedQuery.length >= 6) {
      const { data: lexical, error: lexError } = await client.rpc("match_semantic_cache_lexical", {
        target_language: input.language,
        target_query: input.normalizedQuery,
        min_similarity: 0.72,
      });
      if (!lexError && Array.isArray(lexical) && lexical.length > 0) {
        const hit = lexical[0] as Record<string, unknown>;
        return {
          id: String(hit.id),
          query_text: String(hit.query_text),
          reply: String(hit.reply),
          links: Array.isArray(hit.links) ? (hit.links as QuickLink[]) : [],
          mood: (hit.mood as AvatarMood) ?? "happy",
          similarity: Number(hit.similarity ?? 0.72),
        };
      }
    }

    // 3. Optional high-confidence pgvector similarity match (when embeddings are enabled)
    if (input.embedding) {
      const { data, error } = await client.rpc("match_semantic_cache", {
        target_language: input.language,
        query_embedding: input.embedding,
        min_similarity: input.minSimilarity ?? 0.94,
      });
      if (!error && Array.isArray(data) && data.length > 0) {
        const hit = data[0] as Record<string, unknown>;
        return {
          id: String(hit.id),
          query_text: String(hit.query_text),
          reply: String(hit.reply),
          links: Array.isArray(hit.links) ? (hit.links as QuickLink[]) : [],
          mood: (hit.mood as AvatarMood) ?? "happy",
          similarity: Number(hit.similarity ?? 0),
        };
      }
    }
  } catch {
    // Table may not be migrated yet; fail silently.
  }

  return null;
}

export async function recordSemanticCacheHit(id: string) {
  const client = getSupabaseAdmin();
  if (!client) return;
  try {
    const { data } = await client.from("semantic_cache").select("hit_count").eq("id", id).maybeSingle();
    const next = Number(data?.hit_count ?? 0) + 1;
    await client.from("semantic_cache").update({ hit_count: next }).eq("id", id);
  } catch {
    // Ignore telemetry failures.
  }
}

export async function saveSemanticCacheEntry(input: {
  queryText: string;
  normalizedQuery: string;
  language: ReplyLanguage;
  reply: string;
  links: QuickLink[];
  mood: AvatarMood;
  embedding: number[] | null;
  ttlHours?: number;
}) {
  const client = getSupabaseAdmin();
  if (!client) return;
  const ttlHours = input.ttlHours ?? 72;
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000).toISOString();

  await client
    .from("semantic_cache")
    .insert({
      query_text: input.queryText.slice(0, 500),
      normalized_query: input.normalizedQuery.slice(0, 500),
      language: input.language,
      reply: input.reply.slice(0, 2000),
      links: input.links,
      mood: input.mood,
      embedding: input.embedding,
      grounded: true,
      expires_at: expiresAt,
    })
    .then(() => undefined, () => undefined);
}

export async function invalidateSemanticCache() {
  const client = getSupabaseAdmin();
  if (!client) return;
  await client
    .from("semantic_cache")
    .delete()
    .lt("expires_at", new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString())
    .then(() => undefined, () => undefined);
}

export async function pruneSemanticCache() {
  const client = getSupabaseAdmin();
  if (!client) return;
  await client
    .from("semantic_cache")
    .delete()
    .lt("expires_at", new Date().toISOString())
    .then(() => undefined, () => undefined);
}

// --- Chat Interactions & Feedback (Layer 1 HITL Flywheel) ---

export async function recordChatInteraction(input: ChatInteractionInput): Promise<string | null> {
  const client = getSupabaseAdmin();
  if (!client) return input.id ?? null;

  try {
    const { data, error } = await client
      .from("chat_interactions")
      .insert({
        ...(input.id ? { id: input.id } : {}),
        request_id: input.requestId ?? null,
        route_tier: input.routeTier,
        language: input.language,
        query_text: input.queryText.slice(0, 1000),
        standalone_query: input.standaloneQuery?.slice(0, 1000) ?? null,
        reply_text: input.replyText.slice(0, 2500),
        matched_faq_id: input.matchedFaqId ?? null,
        retrieved_sources: input.retrievedSources ?? [],
        ttft_ms: Math.max(0, Math.round(input.ttftMs ?? 0)),
        latency_ms: Math.max(0, Math.round(input.latencyMs ?? 0)),
        prompt_tokens: Math.max(0, Math.round(input.promptTokens ?? 0)),
        completion_tokens: Math.max(0, Math.round(input.completionTokens ?? 0)),
      })
      .select("id")
      .single();
    if (error || !data) return input.id ?? null;
    return String(data.id);
  } catch {
    return input.id ?? null;
  }
}

export async function recordInteractionFeedback(input: {
  interactionId: string;
  vote: 1 | -1;
  note?: string;
  fallback?: {
    routeTier: RouteTier;
    language: ReplyLanguage;
    queryText: string;
    replyText: string;
  };
}): Promise<{ ok: boolean }> {
  const client = getSupabaseAdmin();
  if (!client) return { ok: false };

  try {
    const { data, error } = await client
      .from("chat_interactions")
      .update({
        feedback: input.vote,
        feedback_note: input.note?.slice(0, 500) ?? null,
      })
      .eq("id", input.interactionId)
      .select("id")
      .maybeSingle();

    if (!error && data) return { ok: true };

    // If the interaction happened client-side (Tier 0) or wasn't persisted yet, upsert it now.
    if (input.fallback) {
      const { error: insertError } = await client.from("chat_interactions").upsert(
        {
          id: input.interactionId,
          route_tier: input.fallback.routeTier,
          language: input.fallback.language,
          query_text: input.fallback.queryText.slice(0, 1000),
          reply_text: input.fallback.replyText.slice(0, 2500),
          feedback: input.vote,
          feedback_note: input.note?.slice(0, 500) ?? null,
        },
        { onConflict: "id" },
      );
      return { ok: !insertError };
    }
  } catch {
    // Table may not be migrated yet.
  }

  return { ok: false };
}

export async function listRecentTier2Interactions(limit = 200): Promise<ChatInteractionRow[]> {
  const client = getSupabaseAdmin();
  if (!client) return [];
  try {
    const { data, error } = await client
      .from("chat_interactions")
      .select(
        "id,route_tier,language,query_text,standalone_query,reply_text,matched_faq_id,retrieved_sources,feedback,feedback_note,created_at",
      )
      .in("route_tier", ["llm_rag", "semantic_cache"])
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error || !data) return [];
    return data as ChatInteractionRow[];
  } catch {
    return [];
  }
}

export async function listFaqCandidates(status?: FaqCandidateRecord["status"]): Promise<FaqCandidateRecord[]> {
  const client = getSupabaseAdmin();
  if (!client) return [];
  try {
    let query = client
      .from("faq_candidates")
      .select("*")
      .order("positive_votes", { ascending: false })
      .order("occurrence_count", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(100);
    if (status) query = query.eq("status", status);
    const { data, error } = await query;
    if (error || !data) return [];
    return data as FaqCandidateRecord[];
  } catch {
    return [];
  }
}

export async function getFaqCandidateById(id: string): Promise<FaqCandidateRecord | null> {
  const client = getSupabaseAdmin();
  if (!client) return null;
  const { data, error } = await client.from("faq_candidates").select("*").eq("id", id).maybeSingle();
  if (error || !data) return null;
  return data as FaqCandidateRecord;
}

export async function saveFaqCandidate(
  candidate: Omit<FaqCandidateRecord, "id" | "created_at" | "updated_at">,
): Promise<FaqCandidateRecord | null> {
  const client = getSupabaseAdmin();
  if (!client) return null;
  const { data, error } = await client
    .from("faq_candidates")
    .insert({
      ...candidate,
      updated_at: new Date().toISOString(),
    })
    .select("*")
    .single();
  if (error || !data) return null;
  return data as FaqCandidateRecord;
}

export async function updateFaqCandidateStatus(id: string, status: FaqCandidateRecord["status"]) {
  const client = getSupabaseAdmin();
  if (!client) throw new Error("Supabase is not configured.");
  const { error } = await client
    .from("faq_candidates")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

// --- Usage Logs & Admin Stats ---

export async function pruneUsageLogs() {
  const client = getSupabaseAdmin();
  if (!client) return;
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  await client.from("usage_logs").delete().lt("created_at", cutoff);
  await client.from("chat_interactions").delete().lt("created_at", cutoff).is("feedback", null).then(() => undefined, () => undefined);
  await pruneSemanticCache();
  await client.from("rate_limits").delete().lt("expires_at", new Date().toISOString()).then(() => undefined, () => undefined);
  const { data } = await client
    .from("usage_logs")
    .select("created_at")
    .order("created_at", { ascending: false })
    .range(9999, 9999);
  const boundary = data?.[0]?.created_at;
  if (boundary) await client.from("usage_logs").delete().lt("created_at", boundary);
}

export async function recordUsageLog(input: UsageLogInput) {
  const client = getSupabaseAdmin();
  if (!client) return;
  const baseRow = {
    route_tier: input.routeTier,
    language: input.language,
    latency_ms: Math.max(0, Math.round(input.latencyMs)),
    tts_chars: Math.max(0, Math.round(input.ttsChars ?? 0)),
    matched_faq_id: input.matchedFaqId ?? null,
  };
  const extendedRow = {
    ...baseRow,
    ttft_ms: Math.max(0, Math.round(input.ttftMs ?? 0)),
    prompt_tokens: Math.max(0, Math.round(input.promptTokens ?? 0)),
    completion_tokens: Math.max(0, Math.round(input.completionTokens ?? 0)),
  };

  const { error } = await client.from("usage_logs").insert(extendedRow);
  if (error) {
    // Fallback if migration 005 has not been applied yet.
    await client.from("usage_logs").insert(baseRow).then(() => undefined, () => undefined);
  }
}

export async function getUsageStats(range: StatsRange = "24h"): Promise<UsageStats> {
  const empty: UsageStats = {
    range,
    totalQueries: 0,
    faqHitRate: 0,
    semanticCacheHits: 0,
    avgLatencyMs: 0,
    avgTtftMs: 0,
    totalPromptTokens: 0,
    totalCompletionTokens: 0,
    positiveVotes: 0,
    negativeVotes: 0,
    pendingCandidates: 0,
    byTier: {},
    byLanguage: {},
    totalTtsChars: 0,
    timeSeries: [],
    recentLogs: [],
  };
  const client = getSupabaseAdmin();
  if (!client) return empty;

  const nowMs = Date.now();
  const rangeConfig: Record<StatsRange, { windowMs: number; bucketMs: number; bucketCount: number; daily: boolean }> = {
    "6h": { windowMs: 6 * 60 * 60 * 1000, bucketMs: 30 * 60 * 1000, bucketCount: 12, daily: false },
    "24h": { windowMs: 24 * 60 * 60 * 1000, bucketMs: 60 * 60 * 1000, bucketCount: 24, daily: false },
    "7d": { windowMs: 7 * 24 * 60 * 60 * 1000, bucketMs: 24 * 60 * 60 * 1000, bucketCount: 7, daily: true },
    "30d": { windowMs: 30 * 24 * 60 * 60 * 1000, bucketMs: 24 * 60 * 60 * 1000, bucketCount: 30, daily: true },
  };
  const cfg = rangeConfig[range] ?? rangeConfig["24h"];
  const sinceIso = new Date(nowMs - cfg.windowMs).toISOString();

  let rows: {
    id: string;
    route_tier: string;
    language: string;
    latency_ms: number;
    ttft_ms?: number;
    prompt_tokens?: number;
    completion_tokens?: number;
    tts_chars: number;
    created_at: string;
  }[] = [];

  const extended = await client
    .from("usage_logs")
    .select("id,route_tier,language,latency_ms,ttft_ms,prompt_tokens,completion_tokens,tts_chars,created_at")
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: false })
    .limit(5000);

  if (!extended.error && extended.data) {
    rows = extended.data as typeof rows;
  } else {
    const legacy = await client
      .from("usage_logs")
      .select("id,route_tier,language,latency_ms,tts_chars,created_at")
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(5000);
    if (!legacy.error && legacy.data) rows = legacy.data as typeof rows;
  }

  let positiveVotes = 0;
  let negativeVotes = 0;
  let pendingCandidates = 0;

  try {
    const [posRes, negRes, candRes] = await Promise.all([
      client
        .from("chat_interactions")
        .select("id", { count: "exact", head: true })
        .eq("feedback", 1)
        .gte("created_at", sinceIso),
      client
        .from("chat_interactions")
        .select("id", { count: "exact", head: true })
        .eq("feedback", -1)
        .gte("created_at", sinceIso),
      client.from("faq_candidates").select("id", { count: "exact", head: true }).eq("status", "pending"),
    ]);
    positiveVotes = posRes.count ?? 0;
    negativeVotes = negRes.count ?? 0;
    pendingCandidates = candRes.count ?? 0;
  } catch {
    // New tables may not be migrated yet.
  }

  if (rows.length === 0) {
    return { ...empty, positiveVotes, negativeVotes, pendingCandidates };
  }

  const byTier: Record<string, number> = {};
  const byLanguage: Record<string, number> = {};
  let latencySum = 0;
  let ttftSum = 0;
  let ttftCount = 0;
  let totalTtsChars = 0;
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let faqHits = 0;
  let semanticCacheHits = 0;

  for (const row of rows) {
    byTier[row.route_tier] = (byTier[row.route_tier] ?? 0) + 1;
    byLanguage[row.language] = (byLanguage[row.language] ?? 0) + 1;
    latencySum += row.latency_ms;
    if ((row.ttft_ms ?? 0) > 0) {
      ttftSum += row.ttft_ms ?? 0;
      ttftCount += 1;
    }
    totalPromptTokens += row.prompt_tokens ?? 0;
    totalCompletionTokens += row.completion_tokens ?? 0;
    totalTtsChars += row.tts_chars;
    if (row.route_tier === "client_faq" || row.route_tier === "db_faq") faqHits += 1;
    if (row.route_tier === "semantic_cache") semanticCacheHits += 1;
  }

  // Build time-windowed buckets aligned to HK time
  const startBucket = Math.floor(nowMs / cfg.bucketMs) * cfg.bucketMs - (cfg.bucketCount - 1) * cfg.bucketMs;
  const bucketMap = new Map<
    number,
    { queries: number; instantHits: number; latencySum: number; ttftSum: number; ttftCount: number }
  >();
  for (let i = 0; i < cfg.bucketCount; i += 1) {
    bucketMap.set(startBucket + i * cfg.bucketMs, { queries: 0, instantHits: 0, latencySum: 0, ttftSum: 0, ttftCount: 0 });
  }
  for (const row of rows) {
    const ts = new Date(row.created_at).getTime();
    if (!Number.isFinite(ts)) continue;
    const slot = Math.floor(ts / cfg.bucketMs) * cfg.bucketMs;
    const bucket = bucketMap.get(slot);
    if (!bucket) continue;
    bucket.queries += 1;
    bucket.latencySum += row.latency_ms;
    if ((row.ttft_ms ?? 0) > 0) {
      bucket.ttftSum += row.ttft_ms ?? 0;
      bucket.ttftCount += 1;
    }
    if (row.route_tier === "client_faq" || row.route_tier === "db_faq" || row.route_tier === "semantic_cache") {
      bucket.instantHits += 1;
    }
  }
  const timeSeries: UsageSeriesPoint[] = [...bucketMap.entries()].map(([slot, b]) => {
    const dt = new Date(slot);
    const datePart = dt.toLocaleDateString("en-US", {
      timeZone: "Asia/Hong_Kong",
      month: "short",
      day: "numeric",
    });
    const timePart = dt.toLocaleTimeString("en-GB", {
      timeZone: "Asia/Hong_Kong",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    return {
      label: cfg.daily ? datePart : timePart,
      timestamp: cfg.daily ? datePart : `${datePart}, ${timePart}:00`,
      queries: b.queries,
      instantHits: b.instantHits,
      avgLatencyMs: b.queries > 0 ? Math.round(b.latencySum / b.queries) : 0,
      avgTtftMs: b.ttftCount > 0 ? Math.round(b.ttftSum / b.ttftCount) : 0,
    };
  });

  return {
    range,
    totalQueries: rows.length,
    faqHitRate: Math.round(((faqHits + semanticCacheHits) / rows.length) * 100),
    semanticCacheHits,
    avgLatencyMs: Math.round(latencySum / rows.length),
    avgTtftMs: ttftCount > 0 ? Math.round(ttftSum / ttftCount) : 0,
    totalPromptTokens,
    totalCompletionTokens,
    positiveVotes,
    negativeVotes,
    pendingCandidates,
    byTier,
    byLanguage,
    totalTtsChars,
    timeSeries,
    recentLogs: rows.slice(0, 20),
  };
}

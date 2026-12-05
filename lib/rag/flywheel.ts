import { generateText } from "ai";
import type { ReplyLanguage } from "@/lib/language";
import { chatModel } from "@/lib/llm/providers";
import { scrubPii } from "@/lib/observability";
import { containsInventedPlace, type Passage } from "@/lib/prompt";
import { readBundledFaqs, type AvatarMood, type CampusFaq, type QuickLink } from "@/lib/rag/corpus";
import { tokenize } from "@/lib/rag/keyword";
import {
  deleteRemoteFaq,
  getFaqCandidateById,
  getRemoteFaqBySlug,
  getSupabaseAdmin,
  invalidateSemanticCache,
  listFaqCandidates,
  listRecentTier2Interactions,
  listRemoteFaqs,
  saveFaqCandidate,
  updateFaqCandidateStatus,
  upsertRemoteFaq,
  type ChatInteractionRow,
  type FaqCandidateRecord,
} from "@/lib/rag/store";
import { normalizeCacheQuery } from "@/lib/router";
import { checkSafety } from "@/lib/safety";
import { FAQ_AUDIO_BUCKET, faqAudioPath } from "@/lib/speech/faq-audio";
import { faqAnswerForLanguage } from "@/lib/rag/faq-utils";
import { isFishConfigured, synthesize } from "@/lib/speech/tts";

const EPHEMERAL_RE = /\b(today|tomorrow|tonight|right now|currently|this week|yesterday)\b|今日|今天|聽日|明天|今晚|而家|现在|剛才|刚才|剛剛|刚刚/i;
const UNCERTAIN_RE = /未有資料|未查到|还没查到|暫時未有|暂时没有|don't have that|couldn't answer|won't guess|唔會亂估|不会乱猜/i;

/**
 * Strict gate for Layer 1.5 Semantic Cache:
 * Only caches standalone, grounded, evergreen answers that passed hallucination checks.
 */
export function isEligibleForSemanticCache(input: {
  query: string;
  reply: string;
  isFollowUpTurn: boolean;
  passages: Passage[];
  allowedPlaces: string[];
}): boolean {
  const q = input.query.trim();
  const r = input.reply.trim();
  if (input.isFollowUpTurn) return false;
  if (q.length < 4 || q.length > 160) return false;
  if (r.length < 18 || r.length > 900) return false;
  if (input.passages.length === 0) return false;
  if (EPHEMERAL_RE.test(q) || EPHEMERAL_RE.test(r)) return false;
  if (UNCERTAIN_RE.test(r)) return false;
  if (containsInventedPlace(r, input.allowedPlaces)) return false;
  return true;
}

function tokenJaccard(a: string, b: string): number {
  const setA = new Set(tokenize(a));
  const setB = new Set(tokenize(b));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  return intersection / (setA.size + setB.size - intersection);
}

function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base.length >= 3 ? base : `faq-${Date.now().toString(36)}`;
}

type SynthesizedDraft = {
  grounded_score: number;
  grounded_reason: string;
  evergreen: boolean;
  suggested_slug: string;
  category: CampusFaq["category"];
  aliases: string[];
  question_en: string;
  question_zh_hk: string;
  question_zh_cn: string;
  answer_en: string;
  answer_zh_hk: string;
  answer_zh_cn: string;
  emotion: AvatarMood;
};

async function synthesizeCandidateDraft(
  representative: ChatInteractionRow,
  sampleQueries: string[],
): Promise<SynthesizedDraft | null> {
  const model = chatModel();
  if (!model) return null;

  try {
    const result = await generateText({
      model,
      temperature: 0.1,
      maxOutputTokens: 700,
      abortSignal: AbortSignal.timeout(12_000),
      system: `You are an AI quality engineer curating Layer 1 FAQs for the HKU Campus Ambassador.
Given recurring visitor queries and the best reply generated from campus notes, return ONLY valid JSON with keys:
- grounded_score (number 0..1; >= 0.8 if factual, specific, and self-contained; < 0.5 if vague, apologetic, or context-dependent)
- grounded_reason (short 1-sentence justification)
- evergreen (boolean; false if time-sensitive like today's schedule)
- suggested_slug (lowercase kebab-case, 3-40 chars)
- category ("faq" | "poi" | "hours" | "directions" | "event")
- aliases (array of 3-8 short search phrases across EN, Cantonese, Mandarin)
- question_en, question_zh_hk, question_zh_cn (concise standalone questions)
- answer_en, answer_zh_hk, answer_zh_cn (warm spoken replies, 2-3 sentences, natural HK Cantonese in zh_hk, Simplified Mandarin in zh_cn, never invent building names)
- emotion ("happy" | "pointing" | "thinking" | "welcome")`,
      prompt: JSON.stringify({
        sampleQueries: sampleQueries.slice(0, 6),
        replyLanguage: representative.language,
        replyText: representative.reply_text,
        sources: representative.retrieved_sources,
      }),
    });

    const jsonText = result.text.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
    const parsed = JSON.parse(jsonText) as Partial<SynthesizedDraft>;
    if (!parsed.question_en || !parsed.answer_en) return null;

    const validCategories = new Set(["faq", "poi", "hours", "directions", "event"]);
    const validEmotions = new Set(["happy", "pointing", "thinking", "welcome"]);

    return {
      grounded_score: Math.max(0, Math.min(1, Number(parsed.grounded_score ?? 0.7))),
      grounded_reason: String(parsed.grounded_reason ?? "LLM-verified draft."),
      evergreen: parsed.evergreen !== false,
      suggested_slug: slugify(String(parsed.suggested_slug ?? parsed.question_en)),
      category: validCategories.has(String(parsed.category))
        ? (parsed.category as CampusFaq["category"])
        : "faq",
      aliases: Array.isArray(parsed.aliases)
        ? parsed.aliases.map((a) => String(a).trim()).filter(Boolean).slice(0, 12)
        : sampleQueries.slice(0, 6),
      question_en: String(parsed.question_en).trim(),
      question_zh_hk: String(parsed.question_zh_hk || parsed.question_en).trim(),
      question_zh_cn: String(parsed.question_zh_cn || parsed.question_en).trim(),
      answer_en: String(parsed.answer_en).trim(),
      answer_zh_hk: String(parsed.answer_zh_hk || parsed.answer_en).trim(),
      answer_zh_cn: String(parsed.answer_zh_cn || parsed.answer_en).trim(),
      emotion: validEmotions.has(String(parsed.emotion)) ? (parsed.emotion as AvatarMood) : "happy",
    };
  } catch {
    return null;
  }
}

function findCloseExistingFaq(query: string, existingFaqs: CampusFaq[]): CampusFaq | null {
  let bestFaq: CampusFaq | null = null;
  let bestSim = 0;
  for (const faq of existingFaqs) {
    const combined = `${faq.question_en} ${faq.question_zh_hk} ${faq.question_zh_cn} ${faq.aliases.join(" ")}`;
    const sim = tokenJaccard(query, combined);
    if (sim > bestSim) {
      bestSim = sim;
      bestFaq = faq;
    }
  }
  return bestSim >= 0.4 ? bestFaq : null;
}

/**
 * Mines recent Tier 2 interactions to discover:
 * 1) High-value recurring or upvoted questions that should be promoted to Layer 1 FAQs
 * 2) Missed phrasings that should be added as aliases to an existing Layer 1 FAQ
 */
export async function mineFaqCandidates(): Promise<{ scanned: number; created: number }> {
  const interactions = await listRecentTier2Interactions(200);
  if (interactions.length === 0) return { scanned: 0, created: 0 };

  const [existingCandidates, remoteFaqs] = await Promise.all([listFaqCandidates(), listRemoteFaqs()]);
  const allFaqs = remoteFaqs.length > 0 ? remoteFaqs : readBundledFaqs();
  const seenInteractionIds = new Set(existingCandidates.flatMap((c) => c.source_interaction_ids));

  const fresh = interactions.filter(
    (row) =>
      !seenInteractionIds.has(row.id) &&
      row.feedback !== -1 &&
      !UNCERTAIN_RE.test(row.reply_text) &&
      !EPHEMERAL_RE.test(row.query_text) &&
      checkSafety(row.query_text).safe &&
      checkSafety(row.reply_text).safe,
  );

  // Cluster similar queries
  type Cluster = {
    seedQuery: string;
    rows: ChatInteractionRow[];
  };
  const clusters: Cluster[] = [];

  for (const row of fresh) {
    const q = scrubPii(row.standalone_query || row.query_text);
    if (q.length < 4 || q.length > 160) continue;

    const match = clusters.find(
      (c) => normalizeCacheQuery(c.seedQuery) === normalizeCacheQuery(q) || tokenJaccard(c.seedQuery, q) >= 0.55,
    );
    if (match) match.rows.push(row);
    else clusters.push({ seedQuery: q, rows: [row] });
  }

  // Only surface clusters with at least 1 positive vote OR asked >= 2 times
  const eligible = clusters.filter(
    (c) => c.rows.some((r) => r.feedback === 1) || c.rows.length >= 2,
  );

  const MINE_BATCH_SIZE = 3;
  const MINE_TIME_BUDGET_MS = 35_000;
  const deadline = Date.now() + MINE_TIME_BUDGET_MS;
  const targets = eligible.slice(0, 12);
  let created = 0;

  for (let i = 0; i < targets.length; i += MINE_BATCH_SIZE) {
    if (Date.now() >= deadline) break;
    const batch = targets.slice(i, i + MINE_BATCH_SIZE);
    const settled = await Promise.allSettled(
      batch.map(async (cluster) => {
        const positiveVotes = cluster.rows.filter((r) => r.feedback === 1).length;
        const negativeVotes = cluster.rows.filter((r) => r.feedback === -1).length;
        const representative = cluster.rows.find((r) => r.feedback === 1) ?? cluster.rows[0]!;
        const sampleQueries = [...new Set(cluster.rows.map((r) => scrubPii(r.standalone_query || r.query_text)))].slice(0, 8);

        const existingMatch = findCloseExistingFaq(cluster.seedQuery, allFaqs);
        const links: QuickLink[] = (representative.retrieved_sources ?? [])
          .filter((s) => s?.sourceUrl && /^https?:\/\//i.test(s.sourceUrl))
          .slice(0, 2)
          .map((s) => ({ label: s.title || s.sourceUrl, url: s.sourceUrl }));

        const draft = await synthesizeCandidateDraft(representative, sampleQueries);
        if (draft && (!draft.evergreen || draft.grounded_score < 0.45)) {
          return false;
        }

        const saved = await saveFaqCandidate({
          status: "pending",
          candidate_type: existingMatch ? "alias_expansion" : "new_faq",
          target_faq_slug: existingMatch?.slug ?? null,
          sample_queries: sampleQueries,
          occurrence_count: cluster.rows.length,
          positive_votes: positiveVotes,
          negative_votes: negativeVotes,
          grounded_score: draft?.grounded_score ?? (positiveVotes > 0 ? 0.8 : 0.65),
          grounded_reason:
            draft?.grounded_reason ??
            (existingMatch
              ? `Closely matches existing FAQ "${existingMatch.slug}". Consider adding as an alias.`
              : "Recurring / positively rated Tier 2 answer ready for staff review."),
          suggested_slug: draft?.suggested_slug ?? slugify(cluster.seedQuery),
          category: draft?.category ?? "faq",
          aliases: draft?.aliases ?? sampleQueries.slice(0, 6),
          question_en: draft?.question_en ?? cluster.seedQuery,
          question_zh_hk: draft?.question_zh_hk ?? cluster.seedQuery,
          question_zh_cn: draft?.question_zh_cn ?? cluster.seedQuery,
          answer_en: draft?.answer_en ?? representative.reply_text,
          answer_zh_hk: draft?.answer_zh_hk ?? representative.reply_text,
          answer_zh_cn: draft?.answer_zh_cn ?? representative.reply_text,
          links,
          emotion: draft?.emotion ?? "happy",
          source_interaction_ids: cluster.rows.map((r) => r.id),
        });

        return Boolean(saved);
      }),
    );

    for (const outcome of settled) {
      if (outcome.status === "fulfilled" && outcome.value) created += 1;
    }
  }

  return { scanned: fresh.length, created };
}

/**
 * Pre-generates Fish Audio MP3s for a newly promoted Layer 1 FAQ across all 3 locales.
 */
async function generatePresetAudioForFaq(faq: CampusFaq): Promise<boolean> {
  const admin = getSupabaseAdmin();
  if (!admin || !isFishConfigured()) return false;

  try {
    const languages: ReplyLanguage[] = ["en", "zh-HK", "zh-CN"];
    const audio: Record<string, string> = {};
    const settled = await Promise.allSettled(
      languages.map(async (language) => {
        const text = faqAnswerForLanguage(faq, language);
        const speech = await synthesize({ text, language, format: "mp3", cacheKey: `preset:${faq.slug}:${language}` });
        const path = faqAudioPath(faq.slug, language);
        const { error } = await admin.storage.from(FAQ_AUDIO_BUCKET).upload(path, speech.bytes, {
          upsert: true,
          contentType: "audio/mpeg",
        });
        return error ? null : { language, path };
      }),
    );
    for (const outcome of settled) {
      if (outcome.status === "fulfilled" && outcome.value) {
        audio[outcome.value.language] = outcome.value.path;
      }
    }
    if (Object.keys(audio).length > 0) {
      await admin
        .from("campus_faqs")
        .update({ audio: { ...audio, version: String(Date.now()) } })
        .eq("slug", faq.slug);
      return true;
    }
  } catch {
    // Non-fatal: FAQ still works immediately with live TTS fallback.
  }
  return false;
}

/**
 * Promotes an approved HITL candidate into Layer 1 (either as a new FAQ or as new aliases on an existing FAQ),
 * computes its 1024-d multilingual embedding, optionally pre-renders preset audio, and invalidates Layer 1.5 cache.
 */
export async function reviewFaqCandidate(input: {
  id: string;
  action: "approve" | "merge_alias" | "reject" | "reopen";
  generateAudio?: boolean;
  faq?: CampusFaq;
  targetFaqSlug?: string;
  aliasesToAdd?: string[];
}): Promise<{
  ok: boolean;
  status: FaqCandidateRecord["status"];
  revertedFrom?: FaqCandidateRecord["status"];
  audioGenerated?: boolean;
}> {
  const candidate = await getFaqCandidateById(input.id);
  if (!candidate) throw new Error("Candidate not found.");

  // Undo / Rollback handler: safely reverses accidental approvals, alias merges, or dismissals.
  if (input.action === "reopen") {
    const previous = candidate.status;
    if (previous === "approved") {
      // Remove the mistakenly promoted Layer 1 FAQ and clear semantic cache.
      await deleteRemoteFaq(candidate.suggested_slug).catch(() => undefined);
      await invalidateSemanticCache();
    } else if (previous === "merged_alias" && candidate.target_faq_slug) {
      // Strip ONLY the aliases that came from this candidate back off the target FAQ.
      const existing = await getRemoteFaqBySlug(candidate.target_faq_slug);
      if (existing) {
        const removeSet = new Set(candidate.sample_queries.map((q) => q.trim().toLowerCase()));
        const cleanedAliases = existing.aliases.filter((a) => !removeSet.has(a.trim().toLowerCase()));
        const updatedFaq: CampusFaq = { ...existing, aliases: cleanedAliases };
        await upsertRemoteFaq(updatedFaq, null);
        await invalidateSemanticCache();
      }
    }
    await updateFaqCandidateStatus(candidate.id, "pending");
    return { ok: true, status: "pending", revertedFrom: previous };
  }

  if (input.action === "reject") {
    await updateFaqCandidateStatus(candidate.id, "rejected");
    return { ok: true, status: "rejected" };
  }

  if (input.action === "merge_alias") {
    const slug = input.targetFaqSlug || candidate.target_faq_slug;
    if (!slug) throw new Error("Target FAQ slug is required for alias merge.");
    const existing = await getRemoteFaqBySlug(slug);
    if (!existing) throw new Error(`Target FAQ "${slug}" not found in Supabase. Seed starter FAQs first.`);

    const additions = (input.aliasesToAdd?.length ? input.aliasesToAdd : candidate.sample_queries)
      .map((a) => a.trim())
      .filter((a) => a.length >= 2 && a.length <= 80);
    const mergedAliases = [...new Set([...existing.aliases, ...additions])];
    const updatedFaq: CampusFaq = { ...existing, aliases: mergedAliases };
    await upsertRemoteFaq(updatedFaq, null);
    await updateFaqCandidateStatus(candidate.id, "merged_alias");
    await invalidateSemanticCache();
    return { ok: true, status: "merged_alias" };
  }

  // Approve as a brand-new Layer 1 FAQ
  const faq: CampusFaq = input.faq ?? {
    slug: candidate.suggested_slug,
    category: candidate.category,
    aliases: candidate.aliases,
    question_en: candidate.question_en,
    question_zh_hk: candidate.question_zh_hk,
    question_zh_cn: candidate.question_zh_cn,
    answer_en: candidate.answer_en,
    answer_zh_hk: candidate.answer_zh_hk,
    answer_zh_cn: candidate.answer_zh_cn,
    links: candidate.links,
    emotion: candidate.emotion,
    motion: null,
  };

  await upsertRemoteFaq(faq, null);
  const audioGenerated = input.generateAudio !== false ? await generatePresetAudioForFaq(faq) : false;
  await updateFaqCandidateStatus(candidate.id, "approved");
  await invalidateSemanticCache();

  return { ok: true, status: "approved", audioGenerated };
}

# HKU Campus Avatar

A talking campus guide for visitors and new students at the University of Hong Kong.

## Architecture (Two-Layer + Fuzzy Cache + HITL Flywheel)

- **Layer 0 (Safety Shield):** Fast (`<1 ms`) trilingual moderation across EN / Cantonese / Mandarin covering adult/NSFW content, profanity, jailbreaks, and self-harm support (HKU CEDARS `3917 8388` & `18111`) at $0 LLM cost, plus direct `/api/tts` abuse blocking.
- **Layer 1 (Instant, $0 LLM, Pre-recorded Voice):** Tier 0 browser FAQ cache + Tier 1 Supabase FAQ router (`pg_trgm` + alias/lexical scoring).
- **Layer 1.5 (TTL Fuzzy Response Cache):** Standalone, grounded, evergreen replies cached for 72h via normalized exact match + Postgres `pg_trgm` similarity (`>= 0.72`), automatically invalidated on knowledge or FAQ updates.
- **Layer 2 (RAG + DeepSeek):** Conversational follow-up query rewriting → heading-aware chunking + BM25 / Postgres FTS + Cantonese/Mandarin cross-lingual expansion (with automatic English keyword retry on zero-hit queries) → DeepSeek streaming → Fish Audio sentence-level streaming TTS with singleflight coalescing.
- **Self-Improving Layer 1 Flywheel:** Visitor 👍/👎 feedback & recurring Tier 2 queries are PII-scrubbed, clustered, groundedness-checked, and surfaced in `/admin` → **Review queue** for 1-click promotion to Layer 1 (with trilingual Fish Audio pre-generation) or alias expansion.

## Run

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000/en](http://localhost:3000/en).

Copy `.env.example` to `.env.local` (only your 3 core services — no extra embedding or Redis accounts required):
- **DeepSeek (`DEEPSEEK_API_KEY`)**: Layer 2 chat, follow-up query rewriting, and candidate drafting.
- **Fish Audio (`FISH_API_KEY`)**: Trilingual Cantonese / Mandarin / English speech synthesis.
- **Supabase (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`)**: Auth + `admin_users` RBAC, FAQs, campus notes, Layer 1.5 response cache, distributed rate limiting (`rate_limits`), feedback/review queue, and Storage.
- Apply SQL migrations in `supabase/migrations/` (`001` through `006`).

## Live2D

1. `public/live2dcubismcore.min.js` is the Cubism runtime the page loads before it can draw the character.
2. Upload validated Cubism 4 `.zip` packs in `/admin` (50 MB cap, zip-bomb and `.model3.json` validation).

## Admin

Staff roles are managed directly in Supabase (`public.admin_users` + Auth `app_metadata.role`) — no `.env` email allowlist needed. Create a user in Supabase Auth, then grant access via `/admin` → **Staff** or in the Supabase SQL Editor:

```sql
select public.grant_admin_by_email('staff@hku.hk', 'owner');
```

Set `CRON_SECRET` in production to protect `/api/cron/tts-cleanup`.

## Checks

```bash
pnpm lint
pnpm test
pnpm eval
pnpm stress
pnpm test:e2e
pnpm build
```

<div align="center">

# HKU AI Ambassador

**A trilingual talking Live2D AI ambassador for The University of Hong Kong**

[![Next.js](https://img.shields.io/badge/Next.js-15.5-000000?style=flat-square&logo=next.js&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres_%2B_Auth_%2B_Storage-3FCF8E?style=flat-square&logo=supabase&logoColor=white)](https://supabase.com/)
[![DeepSeek](https://img.shields.io/badge/LLM-DeepSeek-4D6BFE?style=flat-square)](https://platform.deepseek.com/)
[![Fish Audio](https://img.shields.io/badge/TTS-Fish_Audio-FF6B4A?style=flat-square)](https://fish.audio/)
[![Live2D](https://img.shields.io/badge/Avatar-Live2D_Cubism_%2B_wLipSync-E94E77?style=flat-square)](https://www.live2d.com/)
[![SenseVoice](https://img.shields.io/badge/ASR-SenseVoice_WASM_(On--Device)-7C3AED?style=flat-square)](https://github.com/FunAudioLLM/SenseVoice)
[![Languages](https://img.shields.io/badge/i18n-EN_%7C_粵語_(zh--HK)_%7C_普通话_(zh--CN)-0E3D2C?style=flat-square)](#key-features)
[![CI](https://img.shields.io/badge/CI-Lint_%7C_Vitest_%7C_AI_Eval_%7C_Playwright-22C55E?style=flat-square)](.github/workflows/ci.yml)

</div>

---

## Overview

**HKU AI Ambassador** is an interactive, voice-first web application that welcomes visitors and prospective students to the University of Hong Kong in **English**, **Hong Kong Cantonese**, and **Mandarin**.

It combines **on-device speech recognition** (SenseVoice Small in WebAssembly + WebRTC VAD), a **multi-tier cost-optimized RAG pipeline**, **sentence-level streaming speech synthesis** with **vowel-accurate Live2D lip sync**, a **Human-in-the-Loop (HITL) self-improving Layer 1 flywheel**, and **Supabase-managed RBAC** — designed to run cleanly on just three services (**DeepSeek**, **Fish Audio**, and **Supabase**).

---

## Architecture

```mermaid
flowchart TD
    User["Visitor (Voice Tap-to-Speak or Keyboard)"] --> Safety["Layer 0: Trilingual Safety Shield (<1 ms, $0)"]
    Safety -->|NSFW / Jailbreak / Abuse / Self-Harm| SafeReply["Polite Redirect or HKU CEDARS + 18111 Helpline"]
    Safety -->|Safe| Tier0["Layer 1 (Tier 0): Browser IndexedDB FAQ Cache (~1 ms, $0 + Preset MP3)"]
    Tier0 -->|Miss or Follow-up| Tier1["Layer 1 (Tier 1): Server FAQ Router (pg_trgm + Alias Scoring, $0)"]
    Tier1 -->|Miss| Layer15["Layer 1.5: TTL Fuzzy Response Cache (Exact + pg_trgm >= 0.72, $0)"]
    Layer15 -->|Miss| Rewrite["Follow-up Query Rewriter (Multi-Turn Context)"]
    Rewrite --> RAG["Layer 2: Heading-Aware BM25 / Postgres FTS + Cross-Lingual Expansion"]
    RAG -->|Zero-Hit Fallback| XLang["DeepSeek Cross-Lingual English Keyword Retry"]
    XLang --> RAG
    RAG --> LLM["DeepSeek Streaming + Dynamic Grounding Filter"]
    LLM --> TTS["Fish Audio Streaming TTS (Singleflight Coalescing + Storage Cache)"]
    TTS --> Avatar["Live2D Cubism 4 + wLipSync Vowel Mouth Shapes"]

    LLM -.->|"PII-Scrubbed Log + Visitor 👍/👎"| Flywheel["Nightly / On-Demand Candidate Miner"]
    Flywheel -.->|"Grounded & Evergreen Drafts"| AdminQueue["/admin Review Queue (1-Click Promote or Alias Merge)"]
    AdminQueue -.->|"Auto-Generates Trilingual Audio"| Tier1
```

---

## Key Features

### Voice & Live2D Avatar Experience
- **Tap-to-Speak On-Device ASR:** Runs **SenseVoice Small** inside a browser Web Worker (WASM + OPFS cache) with **WebRTC VAD**; pressing the mic captures one utterance and automatically releases back to the mic button when you finish speaking.
- **Natural Live2D Animation & Vowel Lip Sync:** Uses **PixiJS + Cubism 4 + `wlipsync`** (`A/I/U/E/O` AudioWorklet mouth shapes) with smoothed procedural head gestures executed inside Cubism's `beforeModelUpdate` hook so idle animations never drift or snap.
- **Trilingual Support:** Full UI localization (`next-intl`) and script-pure spoken responses across `en`, `zh-HK`, and `zh-CN`.

### Multi-Layer RAG & Self-Improving Layer 1 Flywheel
- **Layer 1 Instant Answers ($0 LLM):** 47+ curated campus FAQs & POIs with pre-rendered trilingual MP3s, served instantaneously from browser IndexedDB (Tier 0) or Supabase (Tier 1).
- **Layer 1.5 Fuzzy Response Cache ($0 LLM):** Standalone, grounded, evergreen Layer 2 replies are cached for 72 hours via normalized exact match and Postgres `pg_trgm` similarity ($\ge 0.72$), automatically invalidated whenever notes or FAQs change.
- **Layer 2 Grounded RAG:** Heading-aware Markdown chunking (`lib/rag/chunk.ts`), multi-turn follow-up query rewriting (`lib/follow-up-rewrite.ts`), Cantonese/Mandarin-to-English query expansion (`lib/rag/keyword.ts`) with automatic cross-lingual zero-hit retry, and dynamic building-name grounding (`lib/prompt.ts`).
- **HITL Layer 1 Review Queue:** Visitors can rate replies with 👍 / 👎. Recurring or positively rated Tier 2 turns are PII-scrubbed, clustered, groundedness-scored, and surfaced in `/admin` → **Review queue** for **1-click promotion** to Layer 1 (with auto-generated trilingual Fish Audio) or **1-click alias expansion** on an existing FAQ.

### Production Security, Safety & Cost Controls
- **4-Layer Content Moderation (`lib/safety.ts`):** Deterministic `<1 ms` trilingual shield covering adult/NSFW content, profanity/harassment, violent/illegal queries, prompt-injection/jailbreaks, and **self-harm crisis intervention** (pointing immediately to **HKU CEDARS Counselling `3917 8388`** and Hong Kong's **24-hour Mental Health Support Hotline `18111`**). Enforced on client input, `/api/chat`, `/api/tts` (`HTTP 400` on abuse), LLM output caching, and flywheel mining.
- **Supabase Distributed Rate Limiting & Daily Cost Circuit Breakers:** Atomic Postgres RPC (`public.check_rate_limit`) limits per-IP bursts across all serverless instances, backed by daily global caps (`DAILY_LLM_BUDGET`, `DAILY_TTS_BUDGET`) that degrade cleanly to Layer 1 / cached / extractive answers ($0) instead of incurring runaway spend.
- **High-Concurrency Resilience:** Singleflight coalescing merges concurrent identical TTS cache misses into 1 Fish Audio call; concurrency bulkheads (`MAX_CONCURRENT_LLM_STREAMS`, `MAX_CONCURRENT_LIVE_TTS`), upstream fetch timeouts, and hot-path in-memory caching protect against Open Day / Info Day traffic spikes.
- **Supabase-Managed Admin RBAC:** Fail-closed role control in `public.admin_users` synced with Supabase Auth `app_metadata.role` (`owner` / `admin` / `editor`) — managed directly in `/admin` → **Staff** with zero `.env` email allowlists.
- **Hardened Platform Surface:** CSP, HSTS, `X-Frame-Options: DENY`, `Permissions-Policy`, strict ZIP upload validation (`50 MB` compressed / `150 MB` uncompressed / zip-bomb & path-traversal checks / `.model3.json` verification), structured JSON logs with `X-Request-Id`, and `/api/health`.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Framework** | Next.js 15 (App Router), React 19, TypeScript 5, Tailwind CSS 4, Radix UI |
| **State & Data** | Zustand + Immer, TanStack Query, Zod, `idb-keyval`, OPFS |
| **Avatar & Voice** | Live2D Cubism 4 (`pixi-live2d-display`, PixiJS 6), `wlipsync`, SenseVoice Small WASM, WebRTC VAD |
| **AI & Speech** | Vercel AI SDK (`ai` + `@ai-sdk/openai`) with DeepSeek, Fish Audio TTS |
| **Backend & DB** | Supabase Postgres (`pg_trgm`, FTS, `pgvector`), Supabase Auth (RBAC), Supabase Storage |
| **Quality & CI** | ESLint 9, Vitest, Playwright E2E, Custom AI Eval Gate (`pnpm eval`), Live Stress Suite (`pnpm stress`), GitHub Actions |

---

## Project Structure

```text
app/
├── [locale]/                # Localized stage, settings, voices, and admin pages
└── api/
    ├── chat/                # Layer 0 Safety -> Layer 1 -> Layer 1.5 -> Layer 2 RAG + Streaming
    ├── tts/                 # Safety-checked Fish Audio TTS with singleflight + cache
    ├── faqs/ & faq-audio/   # Public cached FAQ catalog & pre-rendered MP3 delivery
    ├── feedback/            # Visitor 👍/👎 feedback endpoint
    ├── telemetry/           # Tier 0 client FAQ beacon for accurate Admin metrics
    ├── health/              # Public subsystem liveness/readiness check
    ├── auth/                # Rate-limited Supabase Auth login/logout
    ├── ingest/              # Admin document ingestion & heading-aware chunking
    ├── cron/tts-cleanup/    # Nightly TTS cache sweep, log pruning & flywheel scan
    └── admin/               # Protected FAQs, Live2D models, stats, candidates & staff RBAC
components/
├── stage/                   # Live2DStage, StageChrome, ModelGate, useGuide hook
├── admin/                   # AdminConsole (Status, Review Queue, FAQs, Docs, Character, Voices, Staff)
└── ui/                      # Reusable Radix + Tailwind primitives
content/knowledge/           # Bundled HKU campus Markdown corpus & 47 trilingual starter FAQs
lib/
├── safety.ts                # Trilingual moderation & crisis-support engine
├── cost-guard.ts            # Global daily LLM & TTS budget circuit breakers
├── rate-limit.ts            # Supabase Postgres distributed rate limiter
├── auth.ts                  # Fail-closed Supabase RBAC (`admin_users` + Auth claims)
├── router.ts                # Layer 1 + Layer 1.5 router
├── follow-up*.ts            # Multi-turn follow-up detection, rewriting & cross-lingual retry
├── prompt.ts                # Grounded system prompt & dynamic building-name filter
├── observability.ts         # Structured JSON logging, request IDs & PII scrubbing
├── rag/                     # Chunking, BM25/FTS retrieval, Supabase store, HITL flywheel
└── speech/ & audio/         # Fish Audio client, singleflight cache, wLipSync, WebRTC VAD
scripts/
├── eval-rag.ts              # Automated AI routing, RAG Recall@5 & grounding eval gate
├── stress-test.ts           # Concurrency, rate-limit & adversarial safety stress runner
├── seed-supabase.ts         # Seeds buckets, bundled campus notes & starter FAQs
└── generate-faq-audio.ts    # Pre-renders trilingual Fish Audio MP3s for Layer 1 FAQs
supabase/migrations/         # Ordered SQL migrations (001 through 006)
```

---

## Getting Started

### 1. Prerequisites
- Node.js 20+ (22 recommended) and `pnpm` 10+
- A [Supabase](https://supabase.com/) project
- A [DeepSeek](https://platform.deepseek.com/) API key (chat still works in extractive fallback mode without one)
- A [Fish Audio](https://fish.audio/) API key (for spoken replies)

### 2. Install & Configure Environment

```bash
pnpm install
cp .env.example .env.local
```

Fill in `.env.local`:

| Variable | Required | Purpose |
| --- | --- | --- |
| `DEEPSEEK_API_KEY` | Recommended | Layer 2 chat, follow-up rewriting & flywheel drafting |
| `DEEPSEEK_BASE_URL` / `DEEPSEEK_MODEL` | Optional | Defaults to `https://api.deepseek.com/v1` / `deepseek-chat` |
| `FISH_API_KEY` | Recommended | Trilingual TTS synthesis (`FISH_VOICE_EN`, `FISH_VOICE_ZH_HK`, `FISH_VOICE_ZH_CN`) |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Yes (Production) | Auth, RBAC, FAQs, notes, cache, rate limits, Storage |
| `CRON_SECRET` | Yes (Production) | Bearer token protecting `/api/cron/tts-cleanup` |
| `DAILY_LLM_BUDGET` / `DAILY_TTS_BUDGET` | Optional | Daily global caps (defaults: `3000` LLM / `6000` live TTS) |

### 3. Apply Supabase Migrations & Seed Admin

Run all SQL files in `supabase/migrations/` (`001` → `006`) via the Supabase SQL Editor or CLI:

```bash
supabase db query --linked -f supabase/migrations/003_ambassador_v2.sql
supabase db query --linked -f supabase/migrations/004_tts_cache.sql
supabase db query --linked -f supabase/migrations/005_production_rag_and_flywheel.sql
supabase db query --linked -f supabase/migrations/006_admin_rbac.sql
```

Create your staff user in **Supabase Auth → Users**, then grant initial owner access in the SQL Editor (subsequent staff can be added directly inside `/admin` → **Staff**):

```sql
select public.grant_admin_by_email('your-staff@hku.hk', 'owner');
```

Seed the bundled knowledge notes and FAQs:

```bash
npx tsx scripts/seed-supabase.ts
```

### 4. Run Locally

```bash
pnpm dev
```

Open [http://localhost:3000/en](http://localhost:3000/en) (or `/zh-HK`, `/zh-CN`) and [http://localhost:3000/en/admin](http://localhost:3000/en/admin).

---

## Verification, Evals & Stress Testing

| Command | What It Verifies |
| --- | --- |
| `pnpm lint` | ESLint 9 across the entire TypeScript/React codebase |
| `pnpm exec tsc --noEmit` | Strict TypeScript type-checking |
| `pnpm test` | Vitest unit tests (routing, safety, RBAC, PII scrubbing, chunking, cache gates, VAD, lip sync, TTS) |
| `pnpm eval` | **AI Eval Gate** — asserts Layer 1 Recall ($\ge 90\%$), Layer 1 Precision ($100\%$), Follow-up Detection ($\ge 95\%$), Layer 2 RAG `Recall@5` ($\ge 90\%$), and Dynamic Grounding |
| `pnpm stress` | **Live Stress & Safety Suite** — 50-user landing wave, 30-user concurrent Layer 1 chat wave, adversarial NSFW/jailbreak/self-harm probes on `/api/chat` & `/api/tts`, and single-IP `HTTP 429` burst verification (set `BASE_URL=...` for staging/prod) |
| `pnpm test:e2e` | Playwright Chromium E2E tests (Live2D desktop & mobile rendering, campus Q&A, admin auth gate) |
| `pnpm build` | Full Next.js 15 production build |

GitHub Actions (`.github/workflows/ci.yml`) automatically runs `lint`, `test`, `eval`, and `build` on every push and pull request.

---

## Deployment (Vercel)

1. Push the repository to GitHub and import into Vercel.
2. Add the environment variables from `.env.example` (including a strong random `CRON_SECRET` — Vercel automatically sends `Authorization: Bearer $CRON_SECRET` to `/api/cron/tts-cleanup` daily at `00:00 Asia/Hong_Kong` per `vercel.json`).
3. Verify `/api/health` returns `"status": "ok"` with all subsystems healthy.
4. Run `BASE_URL=https://your-domain.vercel.app pnpm stress` against the deployed site to validate live concurrency, rate limits, and safety guardrails.

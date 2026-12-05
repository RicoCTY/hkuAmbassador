<div align="center">

<img src="public/hku-logo.png" alt="The University of Hong Kong" height="52" />

# HKU AI Ambassador

**A production-grade, trilingual talking Live2D AI Ambassador for The University of Hong Kong**

[![Next.js](https://img.shields.io/badge/Next.js-15.5-000000?style=flat-square&logo=next.js&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres_%2B_Auth_%2B_Storage-0E6B48?style=flat-square&logo=supabase&logoColor=white)](https://supabase.com/)
[![DeepSeek](https://img.shields.io/badge/LLM-DeepSeek-4D6BFE?style=flat-square)](https://platform.deepseek.com/)
[![Fish Audio](https://img.shields.io/badge/TTS-Fish_Audio-FF6B4A?style=flat-square)](https://fish.audio/)
[![Live2D](https://img.shields.io/badge/Avatar-Live2D_Cubism_4_%2B_wLipSync-E94E77?style=flat-square)](https://www.live2d.com/)
[![SenseVoice](https://img.shields.io/badge/ASR-SenseVoice_WASM_(On--Device)-7C3AED?style=flat-square)](https://github.com/FunAudioLLM/SenseVoice)
[![i18n](https://img.shields.io/badge/Languages-EN_%7C_%E7%B2%B5%E8%AA%9E_%7C_%E6%99%AE%E9%80%9A%E8%AF%9D-0E3D2C?style=flat-square)](#key-features)
[![CI](https://img.shields.io/badge/Quality-Lint_%7C_Vitest_%7C_AI_Eval_%7C_Stress_%7C_Playwright-22C55E?style=flat-square)](.github/workflows/ci.yml)

[Architecture](#architecture) · [Key Features](#key-features) · [Admin Console](#admin-console) · [Security & Cost Controls](#security-moderation--cost-controls) · [Quick Start](#quick-start) · [Verification](#verification-evals--stress-testing) · [Deployment](#deployment-vercel)

</div>

---

## Overview

**HKU AI Ambassador** is an interactive, voice-first web guide built for visitors, prospective students, and campus events at The University of Hong Kong. Visitors can speak or type naturally in **English**, **Hong Kong Cantonese**, or **Mandarin** and receive instant, grounded answers spoken by a Live2D character with vowel-accurate lip sync.

Designed for **low latency, strict factuality, and predictable operating cost**, the entire production stack runs on just **three services** (**DeepSeek**, **Fish Audio**, and **Supabase**).

---

## Architecture

```mermaid
flowchart TD
    Visitor["Visitor (Tap-to-Speak Voice or Keyboard)"] --> L0["Layer 0: Trilingual Safety Shield (<1 ms, $0)"]
    L0 -->|NSFW / Profanity / Jailbreak / Self-Harm| Safe["Polite Redirect or HKU CEDARS 3917 8388 & 18111"]
    L0 -->|Safe| T0["Layer 1 (Tier 0): Browser IndexedDB FAQ Cache (~1 ms, $0 + Preset MP3)"]
    T0 -->|Miss or Follow-up| T1["Layer 1 (Tier 1): Supabase FAQ Router (pg_trgm + Alias Scoring, $0)"]
    T1 -->|Miss| L15["Layer 1.5: TTL Fuzzy Response Cache (Exact + pg_trgm >= 0.72, $0)"]
    L15 -->|Miss| Rewrite["Multi-Turn Follow-up Query Rewriter"]
    Rewrite --> BM25["Layer 2: Heading-Aware BM25 + Cantonese/Mandarin Expansion"]
    BM25 -->|Zero-Hit Fallback| XLang["DeepSeek English Keyword Retry"]
    XLang --> BM25
    BM25 --> LLM["DeepSeek Streaming + Dynamic Building-Name Grounding"]
    LLM --> TTS["Fish Audio Streaming TTS (Singleflight Coalescing + Cache)"]
    TTS --> Stage["Live2D Cubism 4 + wLipSync Vowel Mouth Shapes"]

    LLM -.->|"PII-Scrubbed Log + Visitor 👍/👎"| Miner["Nightly / On-Demand Candidate Miner"]
    Miner -.->|"Grounded, Evergreen Trilingual Drafts"| Queue["/admin Review Queue (Approve · Merge Alias · 1-Click Undo/Rollback)"]
    Queue -.->|"Pre-Generates EN / 粵 / 普 Audio"| T1
```

---

## Key Features

### Voice & Live2D Avatar Experience
- **Tap-to-Speak On-Device ASR:** Runs **SenseVoice Small** inside a browser Web Worker (WASM + OPFS cache) with **WebRTC VAD**. Tap the mic to speak one utterance — once you finish speaking, the mic releases automatically and returns cleanly to the mic button while the guide replies.
- **Smooth Cubism 4 Animation & Vowel Lip Sync:** Powered by **PixiJS 6 + `pixi-live2d-display` + `wlipsync`** (`A/I/U/E/O` AudioWorklet vowel shapes). Procedural head/mood motion runs inside Cubism's `beforeModelUpdate` hook with exponential easing so idle loops never snap or drift.
- **Trilingual Native UX:** Full UI localization (`next-intl`) and script-pure replies across `en`, `zh-HK`, and `zh-CN`.

### Multi-Layer RAG & Self-Improving Layer 1 Flywheel
- **Layer 1 Instant Answers ($0 LLM):** 47+ curated campus FAQs & POIs with pre-rendered trilingual MP3s served from browser IndexedDB (Tier 0) or Supabase (Tier 1).
- **Layer 1.5 Fuzzy Response Cache ($0 LLM):** Standalone, grounded, evergreen replies are cached for 72 hours via normalized exact match + Postgres `pg_trgm` similarity ($\ge 0.72$), automatically invalidated on any FAQ or document update.
- **Layer 2 Grounded Heading-Aware BM25 RAG:**
  - Heading-aware Markdown chunking (`lib/rag/chunk.ts`) preserves `#` / `##` / `###` breadcrumbs inside every chunk.
  - CJK-bigram + Latin BM25 ranking (`lib/rag/keyword.ts`) with Traditional ↔ Simplified folding, Cantonese/Mandarin cross-lingual query expansion, and an automatic DeepSeek English-keyword retry whenever a novel phrasing returns 0 hits.
  - Multi-turn conversational follow-up rewriting (`lib/follow-up-rewrite.ts`) resolves contextual questions like *"所以附近有啲咩食啊？"* or *"幾點開？"* against prior turns.
  - Dynamic grounding filter (`lib/prompt.ts`) allowlists building names present in retrieved passages while blocking hallucinated building names.
- **Human-in-the-Loop (HITL) Layer 1 Flywheel:** Visitors rate replies with 👍 / 👎. Recurring or positively rated Layer 2 queries are PII-scrubbed, clustered, groundedness-scored, and drafted in EN / 粵語 / 普通话 for staff approval in `/admin` → **Review queue**.

---

## Admin Dashboard

- **`⌘K` / `Ctrl+K` Quick Search Palette:** Jump to any section, search & edit any saved answer, or trigger actions from the keyboard.
- **Interactive Analytics (`Overview`):** Time-range selector (**Last 6 hours**, **24 hours**, **7 days**, **30 days**) driving live SVG line/area charts with dashed hover crosshairs, active markers, and floating Hong Kong timestamp tooltips (**Total requests**, **Layer 1 & cache hits**, **Cache hit rate**, **Avg latency**, **Avg TTFT**, **Feedback**, and **System status**).
- **Reversible Review Queue:** Filter tabs (**Pending**, **Approved**, **Merged**, **Dismissed**), inline EN / 粵語 / 普通话 preview, **Edit & approve**, **1-click Undo toast**, and full server-side rollback (**Revert & remove from Layer 1**, **Revert merged aliases**, **Restore to pending**).
- **Friendly Content Editors:** Searchable tables with category filters, click-to-edit tabbed EN / 粵語 / 普通话 FAQ editor with interactive keyword chips & auto-slug, modal Markdown document ingestion, drag-and-drop Live2D `.zip` uploader, compact trilingual voice previewer, and Supabase RBAC **Staff** management.

---

## Security, Moderation & Cost Controls

| Control | Implementation |
| --- | --- |
| **Adult / NSFW & Safety Moderation** | `<1 ms` trilingual filter (`lib/safety.ts`) blocking NSFW, profanity, violence/illegal, and jailbreaks at **\$0 LLM** across client, `/api/chat`, `/api/tts` (`HTTP 400`), cache, and flywheel. Self-harm messages immediately return **HKU CEDARS (`3917 8388`)** & **HK 24h Hotline (`18111`)**. |
| **Distributed Rate Limiting** | Atomic Supabase Postgres RPC (`public.check_rate_limit`) across `/api/chat` (30/min), `/api/tts` (45/min), `/api/auth/login` (10/15m), `/api/feedback`, and `/api/telemetry`. |
| **Daily Global Cost Circuit Breakers** | Hong Kong calendar-day caps (`DAILY_LLM_BUDGET=3000`, `DAILY_TTS_BUDGET=6000` defaults in `lib/cost-guard.ts`). When exhausted, degrades gracefully to Layer 1 FAQs, cached audio, and extractive notes (\$0). |
| **High-Concurrency Resilience** | TTS in-flight singleflight coalescing (shares 1 Fish Audio call across concurrent identical requests), stream concurrency bulkheads (`24` LLM / `12` live TTS), upstream timeouts (`25s` / `15s`), and 60s in-memory passage caching. |
| **Supabase-Managed Admin RBAC** | Fail-closed role authorization in `public.admin_users` synced with Supabase Auth `app_metadata.role` (`owner` / `admin` / `editor`) |
| **Platform Hardening** | CSP (tailored for PixiJS, Live2D WASM, SenseVoice workers & `wlipsync`), HSTS, `X-Frame-Options: DENY`, `Permissions-Policy`, strict ZIP upload validation (`50 MB` compressed / `150 MB` uncompressed / path-traversal & `.model3.json` checks), PII scrubbing, and structured JSON logs with `X-Request-Id`. |

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript 5, Tailwind CSS 4, Radix UI, Lucide Icons |
| **State & Storage** | Zustand + Immer, TanStack Query, Zod, `idb-keyval`, OPFS |
| **Avatar & Voice** | Live2D Cubism 4 (`pixi-live2d-display`, PixiJS 6), `wlipsync`, SenseVoice Small WASM, WebRTC VAD |
| **AI & Speech** | Vercel AI SDK (`ai`, `@ai-sdk/openai`) with DeepSeek, Fish Audio TTS |
| **Backend & DB** | Supabase Postgres (`pg_trgm`, FTS, atomic rate-limit RPC), Supabase Auth (RBAC), Supabase Storage |
| **Testing & CI** | ESLint 9, Vitest, Playwright E2E, Custom AI Eval Gate (`pnpm eval`), Live Stress Suite (`pnpm stress`), GitHub Actions |

---

## Project Structure

```text
app/
├── [locale]/                # Localized stage, settings, voices & admin pages (en / zh-HK / zh-CN)
└── api/
    ├── chat/                # Layer 0 Safety -> Layer 1 -> Layer 1.5 -> Layer 2 BM25 RAG + DeepSeek
    ├── tts/                 # Safety-checked Fish Audio TTS with singleflight + cache
    ├── faqs/ & faq-audio/   # CDN-cached FAQ catalog & pre-rendered trilingual MP3s
    ├── feedback/            # Visitor 👍/👎 feedback endpoint
    ├── telemetry/           # Tier 0 client FAQ beacon for accurate Admin metrics
    ├── health/              # Public subsystem liveness/readiness endpoint
    ├── auth/                # Rate-limited Supabase Auth login & logout
    ├── ingest/              # Admin Markdown document ingestion & heading-aware chunking
    ├── cron/tts-cleanup/    # Daily HK-midnight cache sweep, log pruning & flywheel scan
    └── admin/               # Protected FAQs, Live2D packs, time-ranged stats, review queue & staff RBAC
components/
├── stage/                   # Live2DStage, StageChrome, ModelGate, useGuide
├── admin/                   # Cloudflare-inspired HKU Emerald AdminConsole
├── voices/                  # Searchable trilingual preset voice previewer
└── ui/                      # Radix + Tailwind primitives
content/knowledge/           # Bundled HKU campus Markdown notes & 47 trilingual starter FAQs
lib/
├── safety.ts                # Trilingual moderation & HK crisis-support shield
├── cost-guard.ts            # Global daily LLM & TTS budget circuit breakers
├── rate-limit.ts            # Supabase Postgres distributed rate limiter
├── auth.ts                  # Fail-closed Supabase RBAC (`admin_users` + Auth claims)
├── router.ts                # Layer 1 + Layer 1.5 router
├── follow-up*.ts            # Multi-turn follow-up detection, rewriting & cross-lingual retry
├── prompt.ts                # Grounded system prompt & dynamic building-name filter
├── observability.ts         # Structured JSON logging, request IDs & PII scrubbing
├── rag/                     # Heading-aware chunking, BM25 retrieval, Supabase store & HITL flywheel
└── speech/ & audio/         # Fish Audio singleflight TTS, wLipSync, WebRTC VAD, SenseVoice WASM
scripts/
├── eval-rag.ts              # Automated AI routing, RAG Recall@5 & grounding eval gate
├── stress-test.ts           # Live concurrency, rate-limit & adversarial safety stress runner
├── seed-supabase.ts         # Seeds storage buckets, bundled notes & starter FAQs
└── generate-faq-audio.ts    # Pre-renders trilingual Fish Audio MP3s for Layer 1 FAQs
supabase/migrations/         # Ordered SQL migrations (001 through 006)
```

---

## Quick Start

### 1. Prerequisites
- Node.js 20+ (22 recommended) and `pnpm` 10+
- A [Supabase](https://supabase.com/) project
- A [DeepSeek](https://platform.deepseek.com/) API key (answers degrade gracefully to extractive notes without one)
- A [Fish Audio](https://fish.audio/) API key (for live voice synthesis)

### 2. Install & Configure

```bash
pnpm install
cp .env.example .env.local
```

| Variable | Required | Purpose |
| --- | --- | --- |
| `DEEPSEEK_API_KEY` | Recommended | Layer 2 chat, follow-up rewriting, cross-lingual retry & candidate drafting |
| `DEEPSEEK_BASE_URL` / `DEEPSEEK_MODEL` | Optional | Defaults to `https://api.deepseek.com/v1` / `deepseek-chat` |
| `FISH_API_KEY` | Recommended | Trilingual TTS (`FISH_VOICE_EN`, `FISH_VOICE_ZH_HK`, `FISH_VOICE_ZH_CN`) |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Yes | Auth, RBAC, FAQs, documents, cache, rate limits, Storage |
| `CRON_SECRET` | Yes | Bearer token protecting `/api/cron/tts-cleanup` |
| `DAILY_LLM_BUDGET` / `DAILY_TTS_BUDGET` | Optional | Daily global caps (defaults: `3000` LLM / `6000` live TTS) |

### 3. Apply Migrations & Seed Initial Owner

Apply `supabase/migrations/` (`001` through `006`) via the Supabase SQL Editor or CLI:

```bash
supabase db query --linked -f supabase/migrations/003_ambassador_v2.sql
supabase db query --linked -f supabase/migrations/004_tts_cache.sql
supabase db query --linked -f supabase/migrations/005_production_rag_and_flywheel.sql
supabase db query --linked -f supabase/migrations/006_admin_rbac.sql
```

Create your first staff user in **Supabase Auth → Users**, grant `owner` access once in the SQL Editor (additional staff can be managed inside `/admin` → **Staff**), and seed the bundled campus corpus:

```sql
select public.grant_admin_by_email('your-staff@hku.hk', 'owner');
```

```bash
npx tsx scripts/seed-supabase.ts
```

### 4. Run Locally

```bash
pnpm dev
```

Visit [http://localhost:3000/en](http://localhost:3000/en) (`/zh-HK`, `/zh-CN`) and [http://localhost:3000/en/admin](http://localhost:3000/en/admin).

---

## Verification, Evals & Stress Testing

| Command | Coverage |
| --- | --- |
| `pnpm exec tsc --noEmit` | Strict TypeScript type-checking |
| `pnpm lint` | ESLint 9 across the codebase |
| `pnpm test` | 42 Vitest unit tests (safety, RBAC, PII scrubbing, chunking, routing, cache gates, VAD, lip sync, TTS) |
| `pnpm eval` | **AI Eval Gate** — Layer 1 Recall (`100%`), Precision (`100%`), Follow-up Detection (`100%`), Layer 2 RAG `Recall@5` (`100%`), Dynamic Grounding |
| `pnpm stress` | **Live Stress & Safety Suite** — 50-user landing wave, 30-user concurrent Layer 1 chat wave, adversarial NSFW/jailbreak/self-harm probes on `/api/chat` & `/api/tts`, and `HTTP 429` burst rate-limit check |
| `pnpm test:e2e` | Playwright Chromium E2E tests (Live2D desktop & mobile rendering, Q&A, admin auth gate) |
| `pnpm build` | Full Next.js 15 production build |

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) automatically runs `lint`, `test`, `eval`, and `build` on every push and pull request.

---

## Deployment (Vercel)

1. Import the repository into Vercel and add the environment variables from `.env.example` (including a strong random `CRON_SECRET`).
2. Vercel automatically triggers `/api/cron/tts-cleanup` daily at `00:00 Asia/Hong_Kong` (`vercel.json`).
3. Confirm `/api/health` returns `{"status":"ok", ...}` with all subsystems healthy.
4. Run `BASE_URL=https://your-domain.vercel.app pnpm stress` against production to verify concurrency, rate limiting, and safety guardrails live.
5. **High-traffic events (10k–50k+ visitors/day, e.g., HKU Info Day):** Host the ~230 MB SenseVoice model on a zero-egress CDN (such as Cloudflare R2), run Supabase Pro, and adjust `DAILY_LLM_BUDGET` / `DAILY_TTS_BUDGET` to match your event budget.

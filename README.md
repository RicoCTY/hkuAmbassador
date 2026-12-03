# HKU Campus Avatar

A talking campus guide for visitors and new students at the University of Hong Kong.

## Run

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000/en](http://localhost:3000/en).

Copy `.env.example` to `.env.local`. Chat uses DeepSeek (`DEEPSEEK_API_KEY`). Speech uses Fish Audio (`FISH_API_KEY`). Embeddings run locally with BAAI/bge-m3 — no embedding API. The first ingest or question downloads the ONNX model into `.cache/transformers` (about 500 MB) and keeps it on this machine. Set `EMBEDDING_LOCAL=off` to skip vectors and use keyword search only. Knowledge and admin sign-in use Supabase. Without a chat key, answers still come from the bundled campus notes and FAQs.

## Live2D

1. Download Cubism SDK for Web 5 r.3 and copy `live2dcubismcore.min.js` to `public/`. The file stays gitignored.
2. Import a Cubism 4 `.zip` from the stage. It is stored in the browser with OPFS.

## Admin

Create a user in Supabase Auth. If `ADMIN_EMAIL` is set, only that address can open `/admin`. After the local embedding model has loaded once, use **Seed bundled FAQs** and **Re-index bundled notes** so stored vectors match this machine's BGE-M3. Knowledge lives in Supabase pgvector (`supabase/migrations`). Live2D uploads use a public Storage bucket named `models`.

## Checks

```bash
pnpm test
pnpm test:e2e
pnpm build
```

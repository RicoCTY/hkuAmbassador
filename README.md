# HKU Campus Avatar

A talking campus guide for visitors and new students at the University of Hong Kong.

## Run

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000/en](http://localhost:3000/en).

Copy `.env.example` to `.env.local`. Chat uses DeepSeek (`DEEPSEEK_API_KEY`). Speech uses Fish Audio (`FISH_API_KEY`). Search matches wording in the saved answers and campus notes. Knowledge and admin sign-in use Supabase. Without a chat key, answers still come from the bundled campus notes and FAQs.

## Live2D

1. `public/live2dcubismcore.min.js` is the Cubism runtime the page loads before it can draw the character. It is part of the deployment.
2. Import a Cubism 4 `.zip` from the stage. It is stored in the browser with OPFS.

## Admin

Create a user in Supabase Auth. If `ADMIN_EMAIL` is set, only that address can open `/admin`. Use **Seed bundled FAQs** and **Re-index bundled notes** to load the bundled campus material into Supabase. Knowledge lives in Supabase (`supabase/migrations`). Live2D uploads use a public Storage bucket named `models`.

## Checks

```bash
pnpm test
pnpm test:e2e
pnpm build
```

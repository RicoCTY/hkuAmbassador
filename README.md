# HKU Campus Avatar

A talking campus guide for visitors and new students at the University of Hong Kong.

## Run

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000/en](http://localhost:3000/en).

Copy `.env.example` to `.env.local`. Chat uses Azure or OpenRouter. Hearing and speech use Azure Speech. Knowledge and admin sign-in use Supabase. Without a chat key, answers still come from the bundled campus notes.

## Live2D

1. Download Cubism SDK for Web 5 r.3 and copy `live2dcubismcore.min.js` to `public/`. The file stays gitignored.
2. Import a Cubism 4 `.zip` from the stage. It is stored in the browser with OPFS.

## Admin

Create a user in Supabase Auth. If `ADMIN_EMAIL` is set, only that address can open `/admin`. Knowledge lives in Supabase pgvector (`supabase/migrations`). Model uploads use a public Storage bucket named `models`.

## Checks

```bash
pnpm test
pnpm test:e2e
pnpm build
```

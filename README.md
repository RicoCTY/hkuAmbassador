# HKU Campus Avatar

A talking campus guide for visitors and new students at the University of Hong Kong.

## Run

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000/en](http://localhost:3000/en).

Copy `.env.example` to `.env.local`. Set `CHAT_PROVIDER` and `CHAT_MODEL` there (shown on `/admin`, not in visitor settings). Chat uses Azure or OpenRouter. For the avatar voice, `SPEECH_PROVIDER=edge` works without a key (good for local testing); set Azure Speech keys for production voice and for the microphone. Knowledge and admin sign-in use Supabase. Without a chat key, answers still come from the bundled campus notes.

## Live2D

1. Download Cubism SDK for Web 5 r.3 and copy `live2dcubismcore.min.js` to `public/`. The file stays gitignored.
2. Import a Cubism 4 `.zip` from the stage. It is stored in the browser with OPFS.

## Admin

Create a user in Supabase Auth. If `ADMIN_EMAIL` is set, only that address can open `/admin`. The admin page shows the active chat provider/model from env and the knowledge ingest tools. Knowledge lives in Supabase pgvector (`supabase/migrations`). Model uploads use a public Storage bucket named `models`.

## Checks

```bash
pnpm test
pnpm test:e2e
pnpm build
```

# HKU Campus Avatar

A talking campus guide for visitors and new students at the University of Hong Kong.

## Run

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000/en](http://localhost:3000/en).

Copy `.env.example` to `.env.local` and add the provider keys you have. Text answers still use the bundled campus notes when no chat key is set. Speech, vision, Supabase, LiveKit, R2, and PostHog stay quiet until their keys are present.

## Live2D

1. Download Cubism SDK for Web 5 r.3 and copy `live2dcubismcore.min.js` to `public/`. The file stays gitignored.
2. Import a Cubism 4 `.zip` from the stage. It is stored in the browser with OPFS.
3. A `.vrm` file switches the same stage to the VRM renderer.

## Checks

```bash
pnpm test
pnpm test:e2e
pnpm build
```

Continuous conversation uses `pnpm livekit:agent` after LiveKit credentials and `@livekit/rtc-node` are installed. The turn-based microphone remains the default.

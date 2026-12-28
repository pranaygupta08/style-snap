# StyleSnapbyPG

An AI-powered digital wardrobe web app built with React, TypeScript, Vite, Firebase, and Gemini.

## Features
- **Snap & Extract:** Capture or upload clothing photos (HEIC supported) for AI-powered background removal (ghost mannequin cutout), categorization, color detection, and auto-tagging.
- **AI Magic Editor:** Refine extracted clothing cutouts with natural-language prompts.
- **Wardrobe Gallery:** Organize items into collections, filter by category/color, search by text or AI semantic search, and track brands and wear scores.
- **Occasion Planner:** Get outfit recommendations tailored to an occasion, date, and vibe. Accepting an outfit updates each item's wear score.
- **Vogue AI Stylist:** Text chat grounded in Google Search plus a real-time voice stylist powered by the Gemini Live API.

## Local Development

**Prerequisites:** Node.js 20+

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and set `GEMINI_API_KEY` (temporary for Phase 0 local dev; Phase 1 moves all Gemini calls behind a Cloudflare Pages Functions proxy).
3. Start the dev server:
   ```bash
   npm run dev
   ```

## Scripts
- `npm run dev` — Start Vite dev server
- `npm run build` — Build production bundle to `dist/`
- `npm run preview` — Preview production build locally
- `npm run typecheck` — Run TypeScript type check (`tsc --noEmit`)
- `npm run lint` — Run ESLint
- `npm run test` — Run Vitest unit tests once

## Cloudflare Pages Deployment (Phase 1 AI Proxy)
All Gemini API calls run server-side in `functions/api/*` and require a verified Firebase ID token:
1. Create a KV namespace for quota counters:
   ```bash
   npx wrangler kv namespace create QUOTA_KV
   ```
   Copy the returned ID into `wrangler.toml`.
2. Store your server-only Gemini API key as a Cloudflare secret (never commit it):
   ```bash
   npx wrangler pages secret put GEMINI_API_KEY
   ```
3. Deploy:
   ```bash
   npm run build && npx wrangler pages deploy dist
   ```
For local full-stack testing with `/api/*` functions, run:
```bash
npx wrangler pages dev dist --binding QUOTA_KV
```
(Add `GEMINI_API_KEY=...` to a gitignored `.dev.vars` file for local `wrangler` runs.)

## Architecture
- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4 (no Gemini API key in browser bundle)
- **AI Proxy:** Cloudflare Pages Functions (`/functions/api/*`) verifying Firebase ID tokens via Google public JWKS (`jose`) + KV quotas (10 AI images/day per user, 220/month global)
- **Voice Stylist:** Single-use ephemeral tokens minted by `/api/live-token` with locked model/system prompt constraints
- **Backend / Persistence:** Firebase Auth, Firestore (`wardrobe`, `collections`), Cloud Storage (`{uid}/...`), with offline `localStorage` fallback
- **Security rules:** Version-controlled in `firestore.rules` and `storage.rules`

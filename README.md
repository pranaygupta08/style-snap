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

## Architecture
- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4
- **Backend / Persistence:** Firebase Auth, Firestore (`wardrobe`, `collections`), Cloud Storage (`{uid}/...`), with offline `localStorage` fallback
- **Security rules:** Version-controlled in `firestore.rules` and `storage.rules`
- **AI:** `@google/genai` (moving server-side behind Cloudflare Pages Functions in Phase 1)

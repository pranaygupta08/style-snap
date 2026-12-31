# StyleSnapbyPG

An AI-powered, **end-to-end encrypted (E2EE)** digital wardrobe web app built with React 19, TypeScript, Cloudflare Pages Functions, SQLite Durable Objects, Firebase, and Gemini.

**Live demo:** https://stylesnapbypg.pages.dev *(Google Sign-In required)*

---

## Key Features
- **Closet Head Start (Batch Import):** Upload up to 5 existing outfit or group photos (HEIC supported) plus an optional on-device reference selfie. Gemini matches your face, detects your garments with bounding boxes, crops free client-side previews, flags duplicates, and **auto-polishes your first top item into a free pure-white Studio Cutout**.
- **Studio Cutouts & Magic Editor:** Category-aware ghost-mannequin extraction isolates garments on a pure `#FFFFFF` studio background (stripping people, straps, and clutter). Existing items can be upgraded in-place from the gallery edit modal or refined with natural-language prompts.
- **Zero-Knowledge Photo Vault (E2EE):** Every uploaded photo is encrypted client-side with **AES-256-GCM** before reaching Firebase Storage, with zero public `?token=` download URLs. Dual-slot **PBKDF2-SHA256** (310,000 iterations) wraps the Vault key with both a user passphrase and a one-time recovery code, plus an optional non-extractable IndexedDB key for "Remember this device".
- **Wardrobe Gallery & Smart Search:** Organize garments into collections, filter by category/color, run text or AI semantic search, track brands, and monitor wear scores.
- **Occasion Planner:** Recommends 2–4 wardrobe items tailored to an occasion, date, and vibe, updating wear scores when you accept an outfit.
- **Vogue AI Stylist:** Text chat grounded in Google Search plus a real-time voice stylist powered by the Gemini Live API using single-use ephemeral tokens.

---

## Architecture

```mermaid
flowchart TB
    subgraph Browser["Browser (React 19 + Vite 6 + Tailwind v4)"]
        UI["SPA Views & Wizards"]
        Crypto["Web Crypto E2EE (AES-256-GCM + PBKDF2)"]
        IDB["IndexedDB (Non-extractable Key + Reference Selfie)"]
    end

    subgraph CF["Cloudflare Edge"]
        Pages["Pages Static Hosting"]
        Fn["Pages Functions (/api/*)\nJWKS Auth · Validation · Gemini Proxy"]
        DO["SQLite Durable Object (QUOTA_DO)\nAtomic Daily & Monthly Quotas"]
        KV["QUOTA_KV (Fallback)"]
    end

    subgraph Firebase["Firebase"]
        Auth["Google Auth"]
        FS["Firestore (Metadata & Wrapped Vault Key)"]
        GCS["Cloud Storage ({uid}/enc/*.bin)"]
    end

    subgraph Gemini["Gemini API (@google/genai 3.12)"]
        Text["gemini-3.5-flash-lite"]
        Image["gemini-3.1-flash-lite-image"]
        Live["gemini-live-1"]
    end

    Pages --> UI
    UI --> Crypto
    Crypto --> IDB
    UI --> Auth
    UI --> FS
    Crypto -- "Ciphertext only (uploadBytes / getBytes)" --> GCS
    UI -- "Bearer Firebase ID Token" --> Fn
    Fn --> Auth
    Fn --> DO
    Fn -.-> KV
    Fn --> Text
    Fn --> Image
    Fn -- "1-use ephemeral token" --> Live
    UI -. "Live audio stream" .-> Live
```

---

## Security & Privacy Model
- **Zero AI keys in the browser:** `GEMINI_API_KEY` lives strictly as an encrypted Cloudflare Pages secret. Voice sessions use single-use ephemeral tokens with locked `liveConnectConstraints`.
- **Google-only authentication:** Both the UI and server proxy enforce `firebase.sign_in_provider === 'google.com'` and `email_verified === true` via Google's public JWKS (`jose`).
- **E2EE photos at rest:** Stored blobs use a versioned binary envelope (`[1B version][12B random IV][AES-256-GCM ciphertext + 16B tag]`) downloaded via authenticated `getBytes()` and decrypted only in memory.
- **On-device reference selfies:** Face-matching selfies are stored solely in browser IndexedDB (never saved to Firebase Storage) and sent transiently only during detection.
- **Input validation & atomic quotas:** All image endpoints validate MIME type (`jpeg`, `png`, `webp`) and enforce a 4 MB decoded limit before hitting the single-threaded SQLite Durable Object (`workers/quota-do`) that enforces `10 image credits/day/user`, `60 text calls/day/user`, `220 image calls/month global`, and the 1-time welcome Studio Cutout.
- **Fail-safe Vault loading:** Transient Firestore errors enter a blocking `ERROR` state with retry so an existing Vault key is never accidentally overwritten.
- **Honest cloud disclosure:** Images are processed transiently in memory by the Gemini API only when you explicitly invoke Scan, Analyze, Studio Cutout, Edit, or Try-On.
- **Owner-only rules:** Version-controlled in [`firestore.rules`](firestore.rules) and [`storage.rules`](storage.rules).

---

## Local Development

**Prerequisites:** Node.js 22+

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the frontend dev server:
   ```bash
   npm run dev
   ```
3. *(Optional)* Copy `.env.example` to `.env.local` if overriding public Firebase client config (`VITE_FIREBASE_*`). For local `/api/*` testing, put `GEMINI_API_KEY=...` in a gitignored `.dev.vars` file and run:
   ```bash
   npx wrangler pages dev dist --binding QUOTA_KV
   ```

## Scripts
- `npm run dev` — Start Vite dev server
- `npm run build` — Build production bundle to `dist/`
- `npm run preview` — Preview production build locally
- `npm run typecheck` — Run TypeScript check (`tsc --noEmit`)
- `npm run lint` — Run ESLint
- `npm run test` — Run Vitest unit tests (67 tests across 13 files)

## Deployment
1. Deploy the atomic quota Durable Object Worker (free tier):
   ```bash
   npx wrangler deploy --config workers/quota-do/wrangler.toml
   ```
2. Set the server-side Gemini API key as a Cloudflare Pages secret:
   ```bash
   npx wrangler pages secret put GEMINI_API_KEY --project-name=stylesnapbypg
   ```
3. Build and deploy Cloudflare Pages (binds `QUOTA_DO` and `QUOTA_KV` from `wrangler.toml`):
   ```bash
   npm run build && npx wrangler pages deploy dist --project-name=stylesnapbypg --branch=main
   ```
4. Deploy Firebase rules (`firestore.rules`, `storage.rules`) and configure CORS on your Storage bucket so authenticated `getBytes()` downloads work from your web origins.

---

## Roadmap
- **Phase 2:** Weather-aware outfit planning (Open-Meteo forecast, 3 outfit options, calendar & Today card, garment warmth/season metadata)
- **Phase 3:** Virtual try-on UI (backed by existing `POST /api/tryon` endpoint)
- **Phase 4:** Code-splitting, accessibility/Lighthouse pass, demo showcase polish

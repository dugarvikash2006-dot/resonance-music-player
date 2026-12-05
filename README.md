# Resonance — Offline-First Adaptive Music Player (PWA)

A minimalist, dark-mode-first personal music player web app where users import local audio files (`.m4a`, `.mp3`, `.mp4`), play them through a custom Web Audio API DSP engine, track listening telemetry for Year-End Wrapped, and train a lightweight client-side taste model that adapts over time.

> **Status:** Phase 1 complete (Project scaffold, Dexie IndexedDB schema, and JSON Backup & Restore). Phases 2–6 are planned.

---

## Tech Stack

- **Framework:** React 19 + Vite + TypeScript (strict mode)
- **Styling:** Tailwind CSS v4 (`@tailwindcss/vite`) + `lucide-react`
- **Local Storage:** `dexie` (IndexedDB)
- **Metadata Parsing:** `music-metadata` (`parseBlob`)
- **Offline Support:** `vite-plugin-pwa` (planned for Phase 6)
- **Architecture Principle:** 100% client-side playback, analytics, and taste-model training. Only LRCLIB lyrics and Last.fm discovery will make optional network calls with local caching.

---

## Core Architecture

### 1. IndexedDB Schema (`src/db/db.ts`)

Implemented via `MusicPlayerDB` (`Dexie`):

- **`tracks`**: `id`, `title`, `artist`, `album`, `duration`, `mimeType`, `audioBlob`, `coverBlob?`, `bpm?`, `energy?`, `addedAt`
- **`playlists`**: `id`, `name`, `trackIds[]`, `createdAt`, `updatedAt`
- **`listeningLogs`**: `id`, `trackId`, `artist`, `timestamp`, `secondsPlayed`, `completionRatio`, `skippedEarly`, `seekForwardCount`, `seekBackCount`, `audioMode` (`"normal" | "slowed_reverb"`), `timeBucket` (`"morning" | "afternoon" | "evening" | "late_night"`)
- **`tasteWeights`**: `id` (composite key `${featureKey}::${audioMode}::${timeBucket}`), `featureKey`, `audioMode`, `timeBucket`, `weight`, `updatedAt`
- **`lyricsCache`**: `trackId`, `plainLyrics?`, `syncedLyrics?`, `fetchedAt`

### 2. Web Audio API DSP Chain *(Planned — Phase 2)*

- Dual-deck architecture for gapless playback and equal-power crossfading.
- Graph: `MediaElementSource → 5-Band EQ (BiquadFilterNodes) → Reverb (ConvolverNode + dry/wet GainNodes) → Master Gain → AnalyserNode → Destination`.
- Slowed + Reverb mode (`playbackRate` ~0.85, `preservesPitch = false`, wet reverb mix).
- `navigator.mediaSession` integration for OS media keys and lock-screen controls.

### 3. Self-Training Taste Engine *(Planned — Phase 5)*

- Online Exponential Moving Average updates: `w_new = (1 - alpha) * w_old + alpha * R` (default `alpha = 0.15`).
- Behavioral rewards `R`: early skip (`-1.0`), mid skip (`-0.4`), repeated fast-forwards (`-0.2`), rewind/scrub back (`+0.5`), full listen >80% (`+1.0`), manual replay (`+1.5`).
- Powers Smart Shuffle (85% top-scored for current `timeBucket`, 15% exploration), Curated Mixes (*On Repeat*, *Forgotten Favorites*, *Late Night Mix*), and 1-song Vibe Radio.

---

## Phased Roadmap

- [x] **Phase 1 — Foundation & Backup:** Vite + React + strict TypeScript + Tailwind CSS v4, Dexie schema (`src/db/db.ts`), One-Click JSON Backup & Restore (`src/utils/backup.ts`, `src/components/BackupPanel.tsx`).
- [ ] **Phase 2 — Importer & Audio Engine:** Local file/folder importer (`parseBlob`), dual-deck Web Audio DSP engine (5-band EQ, crossfade, Slowed + Reverb, sleep timer), Media Session API.
- [ ] **Phase 3 — Library UX & Visuals:** Playlists CRUD, Fisher-Yates shuffle, `Cmd + K` Command Palette, dynamic album-art theming, thin-line `AnalyserNode` visualizer, offline-cached LRCLIB synced lyrics.
- [ ] **Phase 4 — Telemetry & Wrapped:** Listening telemetry logging, GitHub-style Listening Heatmap, Skip Graveyard storage cleaner, Year-End Wrapped swipeable story cards.
- [ ] **Phase 5 — Adaptive Taste Engine:** `tasteEngine.ts` EMA learning loop, Smart Shuffle (85/15), Curated Mixes, Vibe Radio.
- [ ] **Phase 6 — Discovery & PWA:** Last.fm similar song discovery (Vercel serverless proxy), `vite-plugin-pwa` offline Service Worker, Vercel deployment config.

---

## Backup & Restore

Use the **JSON Backup & Restore** panel in the UI (powered by `src/utils/backup.ts`) to export or import `playlists`, `listeningLogs`, and `tasteWeights` as a validated JSON file. Raw audio and cover blobs in `tracks` are excluded to keep backups lightweight and portable. Supports both **Merge** (upsert by ID) and **Replace** modes inside a Dexie transaction.

---

## Local Development

```bash
npm install
npm run dev      # Start Vite dev server
npm run build    # Strict TypeScript check (tsc -b) + production bundle
npm run preview  # Preview production build
```

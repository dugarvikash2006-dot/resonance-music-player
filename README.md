# Resonance — Offline-First Adaptive Music Player (PWA)

A minimalist, dark-mode-first personal music player web app where users import local audio files (`.m4a`, `.mp3`, `.mp4`), play them through a custom Web Audio API DSP engine, track listening telemetry for Year-End Wrapped, and train a lightweight client-side taste model that adapts over time.

> **Status:** All 6 phases complete (Project scaffold, Dexie schema, JSON Backup & Restore, local audio importer, dual-deck Web Audio DSP engine with Preamp + 10-band ISO EQ, Media Session, Playlists CRUD, Fisher-Yates & Smart Shuffle 85/15, `Cmd + K` Command Palette, dynamic album-art theming, thin-line visualizer, offline-cached LRCLIB synced lyrics + auto-enrichment, telemetry, Heatmap, Skip Graveyard, Wrapped, self-training Taste Engine with Curated Mixes & 1-Song Vibe Radio, zero-key Deezer + iTunes similar discovery, and `vite-plugin-pwa` offline Service Worker).

---

## Tech Stack

- **Framework:** React 19 + Vite + TypeScript (strict mode)
- **Styling:** Tailwind CSS v4 (`@tailwindcss/vite`) + `lucide-react`
- **Local Storage:** `dexie` (IndexedDB)
- **Metadata Parsing:** `music-metadata` (`parseBlob`)
- **Offline Support:** `vite-plugin-pwa` (`registerType: 'autoUpdate'`, Workbox Service Worker + Web App Manifest)
- **Architecture Principle:** 100% client-side playback, analytics, and taste-model training. Only LRCLIB/iTunes metadata enrichment and zero-key Deezer + iTunes discovery make optional network calls with local caching.

---

## Core Architecture

### 1. IndexedDB Schema (`src/db/db.ts`)

Implemented via `MusicPlayerDB` (`Dexie`):

- **`tracks`**: `id`, `title`, `artist`, `album`, `duration`, `mimeType`, `audioBlob`, `coverBlob?`, `bpm?`, `energy?`, `addedAt`
- **`playlists`**: `id`, `name`, `trackIds[]`, `createdAt`, `updatedAt`
- **`listeningLogs`**: `id`, `trackId`, `artist`, `timestamp`, `secondsPlayed`, `completionRatio`, `skippedEarly`, `seekForwardCount`, `seekBackCount`, `audioMode` (`"normal" | "slowed_reverb"`), `timeBucket` (`"morning" | "afternoon" | "evening" | "late_night"`)
- **`tasteWeights`**: `id` (composite key `${featureKey}::${audioMode}::${timeBucket}`), `featureKey`, `audioMode`, `timeBucket`, `weight`, `updatedAt`
- **`lyricsCache`**: `trackId`, `plainLyrics?`, `syncedLyrics?`, `fetchedAt`
- **`syncedFolders`**: `id`, `name`, `handle` (`FileSystemDirectoryHandle`), `lastSyncedAt?`, `updatedAt` (Dexie v2)

### 2. Web Audio API DSP Chain (`src/audio/audioEngine.ts`)

- Dual-deck architecture (`Deck 0` / `Deck 1`) for gapless preload transitions and equal-power crossfading ($\cos/\sin$ curves via `src/audio/dspMath.ts`).
- Graph: `MediaElementSource → Deck Crossfade Gain → Preamp GainNode (-12dB to +12dB) → 10-Band ISO Graphic EQ (31Hz lowshelf, 62Hz–8kHz peaking Q=1.41, 16kHz highshelf) → Reverb (ConvolverNode + dry/wet GainNodes) → Master Gain (Sleep Timer fade-out) → AnalyserNode → Destination`.
- 11 curated EQ presets grouped into *Moods & Everyday* and *Audiophile Profiles*, EQ On/Off bypass toggle, Reset to Flat, and `localStorage` persistence (`src/audio/eqStorage.ts`).
- Slowed + Reverb mode (`playbackRate = 0.85`, `preservesPitch = false`, algorithmic stereo impulse response reverb mix).
- Sleep Timer with smooth Master Gain fade-out during the final 10 seconds.
- `navigator.mediaSession` integration for macOS media keys, lock-screen metadata, and seek controls, revoking `URL.createObjectURL` instances on every track transition and cleanup.

### 3. Local File & Folder Importer (`src/utils/importer.ts`, `src/utils/folderSync.ts`)

- Imports `.m4a`, `.mp3`, `.mp4`, and browser-supported `audio/*` files via single-file selection, folder (`webkitdirectory`) selection, or persistent **One-Click Folder Sync** (`window.showDirectoryPicker` stored in IndexedDB `db.syncedFolders` on Chromium browsers).
- Parses tags, duration, BPM, and embedded cover artwork locally using `music-metadata` (`parseBlob` + `selectCover`), deduplicates by file signature, and persists in batches to IndexedDB (`db.tracks`).

### 4. Library UX, Visuals & Synced Lyrics (Phase 3)

- **Playlists & Queue (`src/utils/playlists.ts`, `src/utils/shuffle.ts`, `src/components/PlaylistsPanel.tsx`):** Create, rename, and delete playlists; add, remove, and reorder tracks; unbiased Fisher-Yates shuffle anchored on the currently playing track.
- **Command Palette (`src/components/CommandPalette.tsx`):** Keyboard-first `Cmd + K` / `Ctrl + K` modal to search tracks, playlists, and playback/DSP actions.
- **Dynamic Album-Art Theming (`src/utils/theme.ts`):** Samples cover art on an offscreen canvas (`URL.revokeObjectURL` cleaned up immediately) and updates `--accent-rgb` across the player bar, glow, and visualizer.
- **Thin-Line Visualizer (`src/components/Visualizer.tsx`):** High-DPI canvas driven by `AudioEngine.getAnalyserNode()` while playing.
- **Offline-Cached LRCLIB Lyrics & Auto-Enrichment (`src/utils/lrc.ts`, `src/utils/lyrics.ts`, `src/utils/metadataLookup.ts`, `src/utils/enrichment.ts`, `src/components/LyricsPanel.tsx`):** Cleans messy filenames, resolves missing artist/title/album via zero-key iTunes Search + MusicBrainz when online, fetches LRCLIB synced/plain lyrics, caches everything in IndexedDB (`db.tracks`, `db.lyricsCache`, backfilling `db.listeningLogs`), and automatically waits for internet connectivity (`online` event) if imported or played offline.

### 5. Telemetry, Heatmap, Skip Graveyard & Wrapped (Phase 4)

- **Listening Telemetry (`src/utils/telemetry.ts`, `src/audio/audioEngine.ts`):** Tracks active play seconds, completion ratio (playback-rate adjusted), early skips, seek forward/rewind counts, active `audioMode`, and local `timeBucket` (`morning`, `afternoon`, `evening`, `late_night`), saving sessions to `db.listeningLogs`.
- **Listening Heatmap (`src/components/ListeningHeatmap.tsx`, `src/utils/analytics.ts`):** 53-week GitHub-style activity calendar with intensity levels, active days, current/longest streaks, and daily hover breakdown.
- **Skip Graveyard (`src/components/SkipGraveyard.tsx`):** Surfaces repeatedly skipped tracks ranked by IndexedDB blob footprint (`audioBlob + coverBlob`) with individual and bulk pruning.
- **Year-End Wrapped (`src/components/WrappedCards.tsx`):** 5 swipeable/keyboard-navigable story cards (Overview & Persona, #1 Track, Top Artists, Time & Audio Mode Split, Peak Day & Habits).

### 6. Self-Training Taste Engine (Phase 5)

- **EMA Learning Loop (`src/engine/tasteEngine.ts`, `src/engine/tasteMath.ts`):** Online Exponential Moving Average updates (`w_new = (1 - alpha) * w_old + alpha * R`, `alpha = 0.15`) stored in `db.tasteWeights` keyed by `featureKey + audioMode + timeBucket`, with automatic history bootstrapping from prior listening logs.
- **Behavioral Rewards `R`:** Early skip (`-1.0`), mid skip (`-0.4`), repeated fast-forwards (`-0.2`), rewind/scrub back (`+0.5`), full listen >80% (`+1.0`), manual replay (`+1.5`).
- **Smart Shuffle (85 / 15) & Mixes (`src/components/MixesPanel.tsx`):** 3-state shuffle toggle (`Off` → `Fisher-Yates` → `Smart 85/15`), Curated Mixes (*On Repeat*, *Forgotten Favorites*, *Late Night Mix*), and offline **1-Song Vibe Radio** seeded from any track.

### 7. Zero-Key Discovery, Offline PWA & Vercel Deployment (Phase 6)

- **Deezer + iTunes Discovery Proxy (`api/discover.ts`, `src/utils/discover.ts`, `src/components/SimilarDiscovery.tsx`):** Zero-key serverless proxy (also wired into `vite dev` middleware in `vite.config.ts`) that queries Deezer artist radio and related artists with an iTunes Search fallback, caches results offline, and links matches already inside your local library.
- **Offline PWA (`vite.config.ts`, `src/main.tsx`, `public/`):** `vite-plugin-pwa` generates the Service Worker (`sw.js`) and Web App Manifest (`manifest.webmanifest`) with `navigateFallbackDenylist: [/^\/api\//]` so `/api/discover` stays live while the app shell runs 100% offline.
- **Vercel Deployment (`vercel.json`):** Configured for Vite SPA rewrites excluding `/api/*`, plus Service Worker `no-cache` headers — zero environment variables or paid API keys required.

---

## Phased Roadmap

- [x] **Phase 1 — Foundation & Backup:** Vite + React + strict TypeScript + Tailwind CSS v4, Dexie schema (`src/db/db.ts`), One-Click JSON Backup & Restore (`src/utils/backup.ts`, `src/components/BackupPanel.tsx`).
- [x] **Phase 2 — Importer & Audio Engine:** Local file/folder importer (`src/utils/importer.ts` using `parseBlob`), dual-deck Web Audio DSP engine (`src/audio/audioEngine.ts` with Preamp + 10-band ISO EQ, 11 curated presets, bypass toggle, `localStorage` persistence, equal-power crossfade, Slowed + Reverb, sleep timer), Media Session API, and minimalist player/library UI (`src/components/LibraryPanel.tsx`, `src/components/DspControls.tsx`, `src/components/PlayerBar.tsx`).
- [x] **Phase 3 — Library UX & Visuals:** Playlists CRUD (`src/utils/playlists.ts`, `src/components/PlaylistsPanel.tsx`), Fisher-Yates shuffle (`src/utils/shuffle.ts`), `Cmd + K` Command Palette (`src/components/CommandPalette.tsx`), dynamic album-art theming (`src/utils/theme.ts`), thin-line `AnalyserNode` visualizer (`src/components/Visualizer.tsx`), and offline-cached LRCLIB synced lyrics (`src/utils/lrc.ts`, `src/utils/lyrics.ts`, `src/components/LyricsPanel.tsx`).
- [x] **Phase 4 — Telemetry & Wrapped:** Listening telemetry logging (`src/utils/telemetry.ts`), GitHub-style Listening Heatmap (`src/components/ListeningHeatmap.tsx`), Skip Graveyard storage cleaner (`src/components/SkipGraveyard.tsx`), and Year-End Wrapped swipeable story cards (`src/components/WrappedCards.tsx`, `src/components/InsightsPanel.tsx`).
- [x] **Phase 5 — Adaptive Taste Engine:** `src/engine/tasteEngine.ts` + `src/engine/tasteMath.ts` EMA learning loop, Smart Shuffle (85/15), Curated Mixes (*On Repeat*, *Forgotten Favorites*, *Late Night Mix*), and 1-song Vibe Radio (`src/components/MixesPanel.tsx`).
- [x] **Phase 6 — Discovery & PWA:** Zero-key Deezer Radio/Related Artists + iTunes Catalog discovery (`api/discover.ts`, `src/utils/discover.ts`, `src/components/SimilarDiscovery.tsx`), `vite-plugin-pwa` offline Service Worker (`vite.config.ts`, `src/main.tsx`, `public/`), and Vercel deployment config (`vercel.json`).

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

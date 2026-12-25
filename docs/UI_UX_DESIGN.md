# UI/UX Design & Frontend Architecture

VOXORA uses a server-rendered **EJS** architecture enhanced with **vanilla JavaScript**, **GSAP** + **Lenis** motion, a custom **Three.js** 3D character, and a monochrome editorial design system.

## Design System & Tokens

Defined in [public/css/tokens.css](../public/css/tokens.css):

- **Themes:** Dark mode (default) and Light mode, toggled via the topbar button (`#theme-toggle-btn`) or `Ctrl+K` command palette (`public/js/core/theme.js`, `public/js/core/command-palette.js`), persisted in `localStorage`.
- **Dark Palette:** Background `#000000`, surface `#080808`, raised `#101010`, hover `#141414`, border `#242424`, strong border `#3a3a3a`, primary text `#ffffff`, secondary text `#a1a1a1`, muted `#666666`.
- **Accent:** Monochrome primary (`#ffffff` / `#000000` inverted in light mode) with warm amber (`#f59e0b`) reserved for active voice / stop / warning states.
- **Typography:**
  - Display: **Mango Grotesque** (self-hosted `.woff2` in `public/fonts/`, declared in `public/css/fonts.css`)
  - Body: **Geist** (`--font-sans`, with `Inter`, system-ui, and `Noto Sans Devanagari` fallbacks)
  - Technical / Monospace: **Geist Mono** (`--font-mono`)
  - Responsive `clamp()` editorial scale (`--text-hero`, `--text-section`, `--text-page`, `--text-feature`, `--text-card`, `--text-body`, `--text-meta`).

## Brand Identity & Signature Intro

- **Logo & Favicon:** `public/images/voxora-icon.svg` and `public/images/favicon.svg` (monochrome V-mark with apex dot).
- **Signature First-Load Animation:** Implemented in [src/views/partials/intro.ejs](../src/views/partials/intro.ejs) and [public/js/core/intro.js](../public/js/core/intro.js).
  - Plays once per browser session (`sessionStorage` key `voxora-intro-seen`) and respects `prefers-reduced-motion: reduce`.
  - Four-scene GSAP timeline: luminous point & glow → V-mark SVG stroke draw → `VOXORA` letter-by-letter reveal → tagline (`YOUR DOCUMENTS. YOUR VOICE. YOUR INTELLIGENCE.`).

## Core Interaction & Motion System

- **Ambient Atmosphere:** `src/views/partials/atmosphere.ejs` + `public/js/core/atmosphere.js` + `public/css/atmosphere.css`.
- **Floating Bottom Dock:** `src/views/partials/dock.ejs` + `public/js/core/dock.js` replaces traditional sidebars with a centered floating dock (`Overview`, `Documents`, `Voice Session`, `History`, `Settings`) featuring pointer-proximity magnification on fine pointers.
- **Custom Cursor:** `public/js/core/cursor.js` + `public/css/cursor.css` renders a dot + trailing ring on fine pointers with state classes (`cursor-interactive`, `cursor-text`, `cursor-drag`, `cursor-disabled`, `cursor-labeled` via `data-cursor` / `data-cursor-label`).
- **Smooth Scrolling:** `public/js/core/smooth-scroll.js` initializes **Lenis** on desktop/fine-pointer devices, synced with `window.gsap.ticker` and `ScrollTrigger`.
- **GSAP Animations:** `public/js/animations/gsap-manager.js`, `split-text.js`, and `text-reveal.js` animate page headers, cards, and editorial line/word reveals while respecting `prefers-reduced-motion`.
- **Command Palette:** `public/js/core/command-palette.js` (`Ctrl+K` / `Cmd+K`) for quick navigation and theme switching.

## Screens & Views

All pages are rendered via `src/views/layouts/main.ejs` (except `/login`, which uses `src/views/layouts/auth.ejs`):

| Route | Template | Purpose |
|---|---|---|
| `/login` | `pages/login.ejs` | Admin sign-in with CSRF protection |
| `/` | `pages/overview.ejs` | Control room dashboard: ready/processing document counts, total sessions, total minutes, 14-day session activity |
| `/documents` | `pages/documents.ejs` | Document library with search, status filtering, sorting, and pagination |
| `/documents/upload` | `pages/upload.ejs` | Drag-and-drop / file picker upload for PDF, DOCX, and TXT |
| `/documents/:id` | `pages/document-detail.ejs` | Document metadata, processing status/warnings, text preview, reprocess, and delete |
| `/voice` | `pages/voice.ejs` | Document selector (1–5 ready docs), language/mic setup, and full-screen live voice experience |
| `/history` | `pages/history.ejs` | Card-based conversation history (`history-grid`) with search, status filter, and pagination |
| `/history/:id` | `pages/session-detail.ejs` | Session metadata, lifecycle events, and full persisted transcript with source citations |
| `/settings` | `pages/settings.ejs` | Password update form, privacy/retention info, and theme guidance |

## Voice Assistant Experience

### Setup State (`#voice-setup-panel`)
- Side-by-side compact layout: searchable list of `ready` documents (max 5) on the left; language (`auto`, `en-IN`, `hi-IN`, `mr-IN`), microphone selector, privacy/retention notice, and **Start conversation** button on the right.
- If an open session already exists, `#voice-rejoin-banner` offers **Rejoin** or **End session**.

### Full-Screen Live Experience (`#voice-live-panel`)
- Centered vertical composition over a subtle `VOXORA` Mango Grotesque backdrop watermark and studio corner telemetry (`LIVE · WEBRTC`, elapsed timer, `CLICK CHARACTER TO INTERACT`, `GROUNDED RAG · MULTILINGUAL`).
- **Centerpiece:** Three.js 3D Scarf Character (`#voice-character-container`) surrounded by orbital rings and ambient glow.
- **HUD:** 9-bar audio-reactive waveform (`#voice-waveform`), state label (`Initializing`, `Listening`, `Thinking`, `Speaking`, etc.), live caption (`#voice-live-caption`), and floating voice dock (`Mute`, `Transcript` toggle, `End session` button).
- **Transcript Panel:** Collapsible `#voice-transcript-panel` displaying real-time `lk.transcription` segments.

## Error, Permission & Accessibility States

| State | UI Behaviour |
|---|---|
| Microphone permission denied / missing / busy | No session created; `#voice-error-banner` guidance + **Retry** button |
| Browser autoplay blocked | **Enable audio** button (`room.startAudio()` on user click) |
| Agent did not join / disconnected | Error notice + session cleanup |
| Reconnecting | Status badge updates; controls guarded |
| Session already open | Rejoin / End banner on `/voice` |

Accessibility: `aria-live="polite"` on status labels, `aria-pressed` on mute toggle, `aria-expanded` on transcript toggle, skip-to-content link, keyboard-operable controls, and `prefers-reduced-motion` support across intro, cursor, Lenis, GSAP, and Three.js.

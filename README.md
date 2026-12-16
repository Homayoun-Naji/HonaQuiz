<div align="center">
  <img src="public/logo.png" alt="HonaQuiz Logo" width="84" height="84" />
  <h1>HonaQuiz | هُنا کوئیز</h1>
  <p>
    <strong>Persian-first (RTL) platform for practicing Iranian Humanities (علوم انسانی) Konkur entrance exam questions</strong>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Next.js-16.5-black?logo=next.js" alt="Next.js 16.5" />
    <img src="https://img.shields.io/badge/React-19.3-149ECA?logo=react&logoColor=white" alt="React 19.3" />
    <img src="https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white" alt="TypeScript 6.0" />
    <img src="https://img.shields.io/badge/Tailwind_CSS-4.3-06B6D4?logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4.3" />
    <img src="https://img.shields.io/badge/Turso-libSQL-4FF8D2?logo=turso&logoColor=black" alt="Turso libSQL" />
    <img src="https://img.shields.io/badge/Auth.js-v5-purple" alt="Auth.js v5" />
    <img src="https://img.shields.io/badge/PWA-Offline--First-2563EB" alt="Offline-First PWA" />
  </p>
</div>

---

HonaQuiz (**هُنا کوئیز**) is an open-source, offline-capable web application built with Next.js App Router for practicing Iranian national university entrance exam (Konkur) questions across the **Humanities (`علوم انسانی`)** track, with a modular curriculum and question-bank architecture ready to scale to additional tracks.

## Features

### Student Experience
- **Curriculum-Aligned Practice:** 230 curated packages (25 verified questions each) across 10 Humanities subjects and grades 10–12.
- **10-Year Konkur Archive (`1395`–`1404`):** Official national exam packages (including two-session years `1402`–`1404`, excluding Farhangian-only booklets).
- **Practice Mode & Timed Exam Mode:**
  - **Practice Mode:** Instant answer checking, detailed explanations, and verified textbook provenance (`textbookSource`).
  - **Exam Mode:** Official 1/3 negative marking, monotonic deadline timer resistant to backward device-clock jumps, cross-tab submission protection, and zero premature answer leaks (`localStorage` and DB sync never persist exam-mode answers).
- **Zero-Registration + Optional Cloud Sync:** Start practicing immediately as a guest, or sign in with Google OAuth to sync progress and manage your profile (`/profile`).
- **Offline-First PWA (`/offline`):** Selectable study package downloads stored in IndexedDB with image asset verification, offline quiz execution (`/offline/quiz`), and automatic outbox retry upon reconnecting.
- **Faceted Question Search & Math Rendering (`/explore`):** Persian normalization, subject/grade/type filters, and RTL/LTR bidi-isolated KaTeX math rendering.
- **In-Quiz Issue Reporting:** Students can flag question defects directly into the admin triage queue with offline deduplication.

### Admin Dashboard (`/admin`)
- **Role-Based Access Control:** Google OAuth via Auth.js v5 backed by live `admin_accounts` roles (`SUPER_ADMIN` and `ADMIN`), plus an optional `SUPER_ADMIN`-only email/password fallback configured inside `/admin` after the first verified Google OAuth login.
- **Overview & Report Triage:** Real-time platform metrics and paginated ticket review (`new`, `reviewed`, `resolved`) with direct question jumps.
- **Question Editing Studio:** Full CRUD with live KaTeX preview, structured `textbookSource` validation, DB-backed image uploads (`PNG`, `JPG`, `WebP`), and gzipped `.json.gz` archive export/import with automatic pre-import backups.
- **Account & Admin Management:** Safe identity metadata view (`student_accounts`) and `SUPER_ADMIN`-only admin role management.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Framework & UI | Next.js `16.5.2` (App Router, Turbopack), React `19.3.1`, TypeScript `6.0.3` (`strict: true`) |
| Styling & Typography | Tailwind CSS `4.3.5` (`@tailwindcss/postcss`), Vazirmatn (`@fontsource/vazirmatn`), `lucide-react` |
| Math Rendering | KaTeX `0.19.1` |
| Authentication | Auth.js v5 (`next-auth` beta) with Google OAuth + libSQL database sessions & DB-backed rate limiting |
| Database | Turso / libSQL (`@libsql/client`) with local SQLite (`file:./honaquiz-local.db`) fallback |
| Testing & Quality | Node.js built-in test runner (`node --test`), `tsc --noEmit`, ESLint (`eslint-config-next`), custom question-bank validator |

---

## Project Structure

```text
├── public/                 # Static assets, icons, canonical question images, Service Worker (sw.js)
├── rules/                  # Engineering, architecture, security & quality gate docs
├── scripts/                # Bootstrap, question-bank validation, backup, and audit scripts
├── src/
│   ├── app/                # Next.js App Router pages, SEO/PWA routes (robots.ts, manifest.ts), and API routes
│   ├── components/         # UI components, admin/ studio, math/, ui/ primitives
│   ├── data/               # Curriculum definitions (curriculum.ts), registry, and canonical JSON packages
│   ├── hooks/              # Client hooks (useExamSession.ts)
│   ├── lib/                # Domain logic, DB repositories, Auth.js config, validation, PWA/offline engine
│   └── types/              # Shared TypeScript domain & auth types
└── tests/                  # Node.js unit & integration test suites (tests/*.test.mjs)
```

---

## Getting Started (Local Development)

### Prerequisites
- **Node.js `22+`** (required for native TypeScript execution in `node --test` and Next.js 16)
- **npm**

### Setup Steps

1. **Clone the repository and install dependencies:**
   ```bash
   git clone <repository-url>
   cd honaquiz-app
   npm install
   ```

2. **Create your local environment file:**
   ```bash
   cp .env.example .env.local
   ```

3. **Configure environment variables in `.env.local`:**
   - Generate `AUTH_SECRET` (`npx auth secret` or `openssl rand -hex 32`).
   - Add `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` (for Google OAuth sign-in).
   - Set `ADMIN_BOOTSTRAP_EMAIL` to your initial super-admin `@gmail.com` address.
   - Leave `TURSO_DATABASE_URL` empty to automatically use local SQLite (`file:./honaquiz-local.db`), or provide a Turso `libsql://` URL + `TURSO_AUTH_TOKEN`.

4. **Bootstrap the initial `SUPER_ADMIN` record:**
   ```bash
   npm run admin:bootstrap
   ```
   > **Note:** `admin:bootstrap` only inserts the first `SUPER_ADMIN` when `admin_accounts` is empty and refuses to run once any administrator exists. Additional admins must be added from `/admin` by a `SUPER_ADMIN`.

5. **Run the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Environment Variables

| Variable | Description | Default |
| --- | --- | --- |
| `TURSO_DATABASE_URL` | Turso / libSQL URL (`file:./honaquiz-local.db` when unset locally) | — |
| `TURSO_AUTH_TOKEN` | Turso auth token (required when `TURSO_DATABASE_URL` is a remote `libsql://` / `https://` URL) | — |
| `AUTH_SECRET` | Cryptographic secret for Auth.js v5 (`openssl rand -hex 32`) | — |
| `AUTH_GOOGLE_ID` | Google OAuth 2.0 Client ID | — |
| `AUTH_GOOGLE_SECRET` | Google OAuth 2.0 Client Secret | — |
| `AUTH_TRUST_HOST` | Trust reverse-proxy `Host` headers (`true` on Vercel/reverse proxies) | `true` |
| `ADMIN_BOOTSTRAP_EMAIL` | Initial `@gmail.com` address used only by `npm run admin:bootstrap` | — |

---

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the local Next.js development server |
| `npm run build` | Build the production bundle (`next build`) |
| `npm run start` | Start the production Next.js server (`next start`) |
| `npm test` | Run all automated tests (`node --test tests/*.test.mjs`) |
| `npm run validate:questions` | Validate all 243 packages, LaTeX, images, `textbookSource`, and duplicate IDs |
| `npm run typecheck` | Run strict TypeScript type checking (`tsc --noEmit`) |
| `npm run lint` | Run ESLint across the repository |
| `npm run admin:bootstrap` | Create the initial `SUPER_ADMIN` account from `ADMIN_BOOTSTRAP_EMAIL` |

---

## Production Deployment (Vercel + Turso)

1. Provision a **Turso** database (ideally colocated with your Vercel region) and generate a read/write auth token.
2. Set `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `AUTH_SECRET`, `AUTH_TRUST_HOST=true`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, and (if needed) `NEXTAUTH_URL` in your Vercel project settings.
3. Add `https://<your-domain>/api/auth/callback/google` to your Google Cloud OAuth authorized redirect URIs.
4. Run the one-time bootstrap against the production database:
   ```bash
   TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... ADMIN_BOOTSTRAP_EMAIL=you@gmail.com npm run admin:bootstrap
   ```
5. Deploy, sign in to `/admin` via Google OAuth as the `SUPER_ADMIN`, and optionally configure the `SUPER_ADMIN` backup password inside `/admin`.

# HonaQuiz | هُنا کوئیز

An open-source educational technology platform for practicing Iranian university entrance exam (Konkur) questions, currently supporting the Humanities (`علوم انسانی`) theoretical track with a modular architecture designed for expansion to additional tracks.

## Features

- **Curriculum-Aligned Practice Packages:** 230 packages of 25 verified questions across 10 Humanities subjects and grades 10–12.
- **10-Year Konkur Archive:** Official national exam packages (1395–1404) with instant scoring and detailed explanations.
- **Offline-First PWA & Cloud Sync:** Optional Google OAuth student accounts with cross-device progress sync, plus selectable offline package downloads.
- **Question Search & Reporting:** Public faceted question search (`/explore`) and in-quiz error reporting connected to an admin ticket workflow.
- **Admin Dashboard (`/admin`):**
  - **Authentication & RBAC:** Google OAuth via Auth.js v5 paired with database-driven `SUPER_ADMIN` / `ADMIN` authorization in `admin_accounts`, plus an optional email/password fallback exclusively for `SUPER_ADMIN` configured after the first verified Google OAuth login.
  - **Overview & Reports:** Real-time metrics, paginated ticket inspection (`new`, `reviewed`, `resolved`), and direct navigation to reported questions.
  - **Question Bank:** Full CRUD, live preview, DB-backed image uploads, and gzipped `.json.gz` archive import/export.
  - **Users & Admin Management:** Authenticated account identity metadata view (`student_accounts`) and `SUPER_ADMIN`-only administrator management.

## Tech Stack

- **Framework:** Next.js 16 (App Router), React 19, TypeScript
- **Styling:** Tailwind CSS v4, Vazirmatn (`@fontsource/vazirmatn`), Lucide Icons (`lucide-react`)
- **Authentication:** Auth.js v5 (`next-auth`) with Google OAuth and libSQL database sessions
- **Database:** libSQL / Turso (`@libsql/client`) with automatic schema initialization

## Installation & Setup

1. Clone the repository and install dependencies:
   ```bash
   npm install
   ```

2. Copy the example environment file and configure your values:
   ```bash
   cp .env.example .env.local
   ```

3. Configure Google OAuth (`AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`) and set `ADMIN_BOOTSTRAP_EMAIL` to your initial super-admin Gmail address (`@gmail.com`).

4. Initialize the first `SUPER_ADMIN` account in the database:
   ```bash
   npm run admin:bootstrap
   ```
   > **Note:** `admin:bootstrap` only creates the first `SUPER_ADMIN` when `admin_accounts` is empty and refuses to run once any administrator exists. Subsequent administrators must be added by a `SUPER_ADMIN` from `/admin`.

5. Run the development server:
   ```bash
   npm run dev
   ```

## Environment Variables

| Variable | Description | Default |
| --- | --- | --- |
| `TURSO_DATABASE_URL` | Turso / libSQL connection URL (`file:./honaquiz-local.db` if unset) | — |
| `TURSO_AUTH_TOKEN` | Turso authentication token (required for remote Turso databases) | — |
| `AUTH_SECRET` | Secret key for Auth.js v5 (`openssl rand -hex 32`) | — |
| `AUTH_GOOGLE_ID` | Google OAuth 2.0 Client ID | — |
| `AUTH_GOOGLE_SECRET` | Google OAuth 2.0 Client Secret | — |
| `AUTH_TRUST_HOST` | Trust reverse-proxy `Host` headers (`true` in production) | `true` |
| `ADMIN_BOOTSTRAP_EMAIL` | Initial `@gmail.com` address for `npm run admin:bootstrap` | — |

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js development server |
| `npm run build` | Build the production bundle |
| `npm run start` | Start the production server |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm run lint` | Run ESLint checks (`eslint .`) |
| `npm run validate:questions` | Validate question bank JSON files and detect duplicates |
| `npm run admin:bootstrap` | Create the initial `SUPER_ADMIN` record from `ADMIN_BOOTSTRAP_EMAIL` |
| `npm test` | Run the Node.js test suite (`tests/*.test.mjs`) |

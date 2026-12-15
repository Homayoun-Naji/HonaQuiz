# HonaQuiz | هُنا کوئیز

An open-source educational technology platform for practicing Iranian university entrance exam (Konkur) questions, currently supporting the Humanities (`علوم انسانی`) theoretical track with a modular architecture designed for expansion to additional tracks.

## Features

- **Curriculum-Aligned Practice Packages:** 230 packages of 25 verified questions across 10 Humanities subjects and grades 10–12.
- **10-Year Konkur Archive:** Official national exam packages (1395–1404) with instant scoring and detailed explanations.
- **Zero-Registration Student Experience:** Lightweight first-name personalization and browser-local progress storage (`localStorage`).
- **Question Reporting System:** In-quiz reporting dialog with structured categories and server-side validation, connected to an admin ticket-management workflow.
- **Admin Dashboard (`/admin`):**
  - **Overview:** Real-time metrics for visitors, users, questions, and report statuses.
  - **Reports:** Ticket inspection, status management (`new`, `reviewed`, `resolved`), and direct navigation to the reported question.
  - **Question Bank:** Full CRUD (search, filter, create, edit, delete) backed by libSQL/Turso overrides.
  - **Users:** Registered visitor list with first-visit and last-activity tracking, search, sorting, and pagination.

## Tech Stack

- **Framework:** Next.js 15 (App Router), React 19, TypeScript
- **Styling:** Tailwind CSS, Vazirmatn (`@fontsource/vazirmatn`), Lucide Icons (`lucide-react`)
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

3. Run the development server:
   ```bash
   npm run dev
   ```

## Environment Variables

| Variable | Description | Default |
| --- | --- | --- |
| `TURSO_DATABASE_URL` | Turso / libSQL connection URL (uses `file:./honaquiz-local.db` if unset) | — |
| `TURSO_AUTH_TOKEN` | Turso authentication token (required for remote Turso databases) | — |
| `ADMIN_PHONE` | Bootstrap administrator phone number | `09010644801` |
| `ADMIN_INITIAL_PASSWORD` | Initial admin password (forced change on first login) | `1234` |
| `ADMIN_SESSION_SECRET` | Secret key for signing HTTP-only admin session cookies | — |

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js development server |
| `npm run build` | Build the production bundle |
| `npm run start` | Start the production server |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm run lint` | Run Next.js ESLint checks |
| `npm run validate:questions` | Validate question bank JSON files and detect duplicates |
| `npm test` | Run the Node.js test suite (`tests/*.test.mjs`) |

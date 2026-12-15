# HonaQuiz (هُنا کوئیز) — Agent Entry Guide

## Required Workflow

Follow this reading and execution sequence for every task:

```text
AGENTS.md
    ↓
rules/README.md
    ↓
Relevant rule documents for the current task
    ↓
Inspect existing implementation
    ↓
Implement, test, and commit on develop
```

**Mandatory:** Read [`rules/README.md`](./rules/README.md) before making any changes. It maps each task type to the exact rule documents you must follow.

---

## What HonaQuiz Does & Product Scope

**HonaQuiz** is a Persian-first (`dir="rtl"`) web platform for practicing Iranian Humanities (`علوم انسانی`) university entrance exam (Konkur) questions:

- **Curriculum Practice:** 230 packages of 25 verified questions across 10 Humanities subjects and grades 10–12 (`src/data/curriculum.ts`).
- **10-Year Konkur Archive:** Official national exam packages (`1395`–`1404`, including two-session years `1402`–`1404`, excluding Farhangian-only booklets).
- **Student Modes:** Zero-registration experience with Practice Mode (instant feedback + explanations + verified textbook provenance) and timed Exam Mode (1/3 negative marking, monotonic clock defense, session-scoped review answers).
- **Admin Dashboard (`/admin`):** Overview metrics, student question reports, Question Editing Studio with live preview & DB-backed image uploads, and gzipped `.json.gz` archive import/export with pre-import backups.

---

## Tech Stack

- **Framework & UI:** Next.js `15.1.0` (App Router), React `19.0.0`, TypeScript `5.7.2` (`strict: true`), Tailwind CSS `3.4.15`, `@fontsource/vazirmatn`, `lucide-react`
- **Math:** `katex` (`0.19.1`) with RTL/LTR bidi isolation (`RichMathText`, `MathRenderer`)
- **Database:** `@libsql/client` (`0.14.0`) for Turso / local SQLite (`file:./honaquiz-local.db` fallback)
- **Validation & Testing:** Node.js built-in test runner (`node --test`), `scripts/validate-questions.mjs`, `tsc --noEmit`, ESLint (`eslint-config-next`)

---

## Major Directories

```text
src/
├── app/            # Next.js App Router pages (Server Components by default) & API routes
├── components/     # UI components ("use client" only when interactive), admin/, math/, ui/
├── data/           # curriculum.ts, registry.ts, and canonical questions/*.json packages
├── hooks/          # Client hooks (useExamSession.ts)
├── lib/            # Pure domain logic, DB/repo, auth, validation, scoring, archive, storage
└── types/          # Shared TypeScript interfaces and unions (quiz.ts)
public/images/      # Static question images (/images/questions/...)
scripts/            # Question validation, backup, and textbook-source audit scripts
tests/              # Node test suites (tests/*.test.mjs)
rules/              # Project-wide engineering rules & roadmap (start at rules/README.md)
```

---

## Key Architectural Conventions

- **Server Components by default:** Use `"use client"` only when browser APIs, state, or event handlers are required. Dynamic DB-backed pages export `dynamic = "force-dynamic"`.
- **Two-layer question bank:** Base JSON files (`src/data/questions/*.json`, registered in `src/data/registry.ts`) merged with `question_records` overrides in Turso/libSQL keyed by `(package_id, id)`.
- **Shared renderers & validators:** Reuse `QuestionCardContent` across student quiz, review, and Admin Studio preview; keep validation aligned across `src/lib/question-validation.ts`, `src/lib/textbook-source.ts`, `src/lib/question-bank-archive.ts`, and `scripts/validate-questions.mjs`.
- **Git branches:** Work exclusively on `develop`. Never commit directly to `main`, and never push unless explicitly instructed.

---

## Essential Commands

```bash
npm run dev                 # Start local Next.js dev server
npm test                    # Run all unit/integration tests (tests/*.test.mjs)
npm run validate:questions  # Validate all 243 packages, LaTeX, images, textbookSource & duplicates
npm run typecheck           # Run TypeScript strict type checking (tsc --noEmit)
npm run lint                # Run ESLint checks
npm run build               # Run production Next.js build
```

---

## Question Bank Data-Integrity Warnings

- **Never** fabricate textbook sources, codes, lesson titles, or page numbers. Use `{ "status": "unmapped" }` whenever provenance is uncertain.
- **Never** leak `textbookSource`, correctness feedback, or explanations during an active Exam Mode attempt before submission, or persist Exam Mode answers in `localStorage`.
- **Never** run bulk modifications on `src/data/questions/*.json` without backing up (`node scripts/backup-question-bank.mjs`) and verifying with `npm run validate:questions`.

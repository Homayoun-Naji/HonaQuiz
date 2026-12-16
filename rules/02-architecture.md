# 02 — Project Architecture

This document describes the actual architecture of **HonaQuiz (هُنا کوئیز)** and the boundaries future changes must preserve.

---

## 1. Tech Stack & Runtime

- **Framework:** Next.js `15.1.0` (App Router), React `19.0.0`, TypeScript `5.7.2`
- **Styling:** Tailwind CSS `3.4.15`, `@fontsource/vazirmatn`, `lucide-react`
- **Math:** `katex` (`0.19.1`)
- **Database:** `@libsql/client` (`0.14.0`) targeting local SQLite (`file:./honaquiz-local.db`) or remote Turso libSQL
- **Tests & Validation:** Node.js built-in test runner (`node --test tests/*.test.mjs`) and `scripts/validate-questions.mjs`

---

## 2. Directory Structure & Dependency Direction

```text
src/
├── app/            # Next.js App Router pages and API route handlers
│   ├── api/        # REST endpoints (public + admin-protected)
│   └── ...         # Route pages (Server Components by default)
├── components/     # UI components ("use client" only where interactive)
│   ├── admin/      # Admin dashboard tabs and studio modals
│   ├── math/       # KaTeX rendering components
│   └── ui/         # Reusable Modal, ConfirmModal, Dropdown primitives
├── data/           # Static curriculum metadata, package registry, and JSON banks
│   └── questions/  # 243 canonical base question package JSON files
├── hooks/          # Client React hooks (e.g., useExamSession.ts)
├── lib/            # Core domain logic, DB, auth, validation, scoring, storage
└── types/          # Shared TypeScript domain types (src/types/quiz.ts)
```

### Dependency Rules

- `src/types/` must have no runtime dependencies on UI, hooks, or database modules.
- `src/lib/` pure domain modules (`scoring.ts`, `math.ts`, `textbook-source.ts`, `question-validation.ts`, `exam-timer.ts`, `exam-lifecycle.ts`, `quiz-session.ts`, `image-assets.ts`, `image-viewer.ts`, `keyboard-nav.ts`, `question-bank-archive.ts`) must **not** import React components or Next.js server/client APIs so they stay testable directly in Node.js.
  - Note: When importing sibling TypeScript modules from `src/lib/` that are also imported by `tests/*.test.mjs` (Node native TypeScript stripping), preserve explicit `.ts` extensions where already used (e.g., `import ... from "./scoring.ts"`).
- `src/components/` and `src/hooks/` must **not** import server-only database modules (`@/lib/db`, `@/lib/auth`, `@/lib/question-bank`, `@/lib/image-assets-server`).
- `src/app/api/**` handlers validate input, enforce auth (`requireAdminSession()` for `/api/admin/**`), and delegate domain/persistence work to `src/lib/`.

---

## 3. Server Components vs. Client Components

- **Default to Server Components** in `src/app/**/page.tsx` (`HomePage`, `SubjectsPage`, `SubjectGradePackagesPage`, `Konkur10YearsPage`, `QuizPage`, `QuizReviewPage`, `AdminPage`).
- Pages that depend on live DB overrides or admin cookies (`src/app/quiz/[packageId]/page.tsx`, `src/app/quiz/[packageId]/review/page.tsx`, `src/app/admin/page.tsx`) explicitly export `export const dynamic = "force-dynamic"`.
- Mark components with `"use client"` **only** when they need React state, effects, browser storage (`localStorage`/`sessionStorage`), DOM measurements, or event handlers (`QuizRunner`, `QuizReviewClient`, `AdminDashboardClient`, `VisitorGate`, `Header`, `Modal`, `RichMathText`).
- Pass resolved initial data from Server Components to Client Components via props rather than fetching static/initial payloads redundantly on mount.

---

## 4. Question Bank & Persistence Architecture

HonaQuiz uses a two-layer question-bank model:

1. **Base JSON Packages (`src/data/questions/*.json`):** Registered explicitly in `PACKAGE_LOADERS` inside `src/data/registry.ts` and indexed by `src/data/curriculum.ts`.
2. **Database Overrides (`question_records` table):** Managed through `QuestionBankRepository` / `LibsqlQuestionBankRepository` (`src/lib/question-bank-repository.ts`) and merged with base packages in `src/lib/question-bank.ts` (`getPackageQuestionsWithOverrides`, `getAllQuestionsWithOverrides`).
   - Records use composite primary key `(package_id, id)` with `action` (`upsert` | `delete`).
   - Official Konkur questions may share an ID across a `konkur-*` package and a subject `*-pkg-*` package; never collapse overrides by `id` alone without `packageId`.

---

## 5. Student Session & Scoring Architecture

- **Practice Mode vs. Exam Mode:** Mode selection (`QuizModeSelector`), scoring (`src/lib/scoring.ts`), lifecycle (`src/lib/exam-lifecycle.ts`), timer (`src/lib/exam-timer.ts`), and hook orchestration (`src/hooks/useExamSession.ts`) share centralized contracts.
- **No Duplicate Renderers:** Student quiz questions, review screens, and the Admin Studio live preview must all render through `QuestionCardContent` (`src/components/QuestionCardContent.tsx`) so layout, math directionality, image placement, and explanation/source display remain consistent.
- **Client-Only Student Progress:** Student progress, first name, visitor token, active exam sessions, and exam review answers live in browser storage (`src/lib/storage.ts`), never in user accounts.

---

## 6. Extending Existing Patterns

- Before adding a new helper, route, or UI component, inspect `src/lib/`, `src/components/`, and `src/app/api/` to check whether an existing module already covers the responsibility.
- Improve existing modules incrementally; do not introduce parallel abstractions (e.g., an ORM, Redux/Zustand, or a second validation pipeline) when the current architecture handles the requirement cleanly.

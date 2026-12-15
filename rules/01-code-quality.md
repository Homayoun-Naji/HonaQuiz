# 01 — Code Quality Standards

These standards apply to every TypeScript, JavaScript, and React file in `src/`, `scripts/`, and `tests/`.

---

## 1. TypeScript Type Safety

- `tsconfig.json` enforces `"strict": true`. Keep all code strict-mode compliant without weakening compiler options.
- Use explicit, accurate types for function parameters, exported interfaces, API payloads, and discriminated unions (see `ExamSessionState`, `PracticeSessionState`, and `QuestionTextbookSource` in `src/types/quiz.ts`).
- Do **not** introduce `any`, `@ts-ignore`, `@ts-nocheck`, or unsafe `as` casts to silence type errors.
  - When narrowing `unknown` input (such as JSON bodies, `localStorage` data, or archive files), write explicit type guards or validation functions (following `src/lib/question-validation.ts` and `src/lib/textbook-source.ts`).
  - Use `eslint-disable` comments only when truly unavoidable, with a brief explanation of why.

---

## 2. Naming & Clarity

- Use descriptive, domain-accurate names (`getPackageQuestionsWithOverrides`, `validateAndNormalizeTextbookSource`, `calculateDetailedQuizScore`).
- Keep identifiers consistent with existing project conventions:
  - React components: `PascalCase` (`QuizRunner.tsx`, `QuestionCardContent.tsx`).
  - Hooks: `use*` (`useExamSession.ts`).
  - Shared utilities and domain modules: `kebab-case` (`question-bank.ts`, `image-assets-server.ts`, `exam-lifecycle.ts`).
  - Unused parameters or intentionally omitted destructured fields: prefix with `_` (enforced by `eslint.config.mjs` `@typescript-eslint/no-unused-vars`).

---

## 3. Single Responsibility & Modularity

- Keep pure business logic, validation, scoring, and state-transition helpers in `src/lib/*.ts` so they can be imported and unit-tested directly under `node --test` without React or Next.js runtime dependencies.
- Keep functions focused with shallow nesting and early returns (guard clauses) rather than deeply nested `if/else` chains.
- Handle variants uniformly through mappings, lookup tables, or shared helpers instead of duplicating `if/elif` branches.
- Do **not** blindly split small, cohesive components into multiple files. Extract a new module or component only when it prevents real duplication, isolates pure logic for testing, or clarifies a clear boundary.

---

## 4. Avoiding Duplication & Overengineering

- Reuse existing shared modules rather than reimplementing them:
  - Question rendering: `QuestionCardContent` (`src/components/QuestionCardContent.tsx`)
  - Math parsing/validation: `src/lib/math.ts`, `RichMathText`, `MathRenderer`
  - Textbook-source validation/formatting: `src/lib/textbook-source.ts`, `formatQuestionTextbookSource` (`src/data/curriculum.ts`)
  - Scoring and review filtering: `src/lib/scoring.ts`
  - Dialogs and dropdowns: `Modal`, `ConfirmModal`, `Dropdown` (`src/components/ui/`)
- Do **not** introduce new third-party dependencies, state-management libraries, or speculative abstractions without a concrete, verified requirement.

---

## 5. Error Handling

- Never swallow unexpected errors silently without a fallback or clear failure state.
- For validation and repository boundaries, return explicit discriminated result objects (`{ ok: true, ... } | { ok: false, error: string }`) or throw descriptive `Error` instances when transactional rollback is required.
- In API routes (`src/app/api/**`), return user-safe Persian error messages with accurate HTTP status codes (`400`, `401`, `403`, `404`, `409`, `413`, `500`) and never expose raw stack traces or internal secrets.
- In browser storage helpers (`src/lib/storage.ts`), guard `window`, `localStorage`, and `sessionStorage` access against private-browsing/quota errors and clean up corrupted JSON payloads safely.

---

## 6. Cleanliness & Comments

- Remove dead code, unused imports, unused variables, and debug `console.log` statements before finishing work.
- Preserve existing comments and docstrings unrelated to your changes.
- Write comments sparingly to explain **why** an invariant, constraint, or workaround exists (for example, why Exam Mode answers stay in `sessionStorage` or why clock skew anchors are used), not to restate what the code obviously does.

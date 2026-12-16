# HonaQuiz Engineering Rules Roadmap

This directory defines the project-wide engineering standards for **HonaQuiz (هُنا کوئیز)**. It is designed so coding agents can read only the documents relevant to their task without loading unnecessary context.

> **Mandatory Entry Sequence:** Every coding agent MUST read the root [`AGENTS.md`](../AGENTS.md) and this roadmap (`rules/README.md`) before modifying any file in the repository.

---

## Required Reading by Task Type

| Task type | Required rules (in order) |
|---|---|
| **Every coding task** | [`01-code-quality.md`](./01-code-quality.md) → [`02-architecture.md`](./02-architecture.md) |
| **UI, layout, math, or component changes** | [`04-ui-ux-accessibility.md`](./04-ui-ux-accessibility.md) → [`01-code-quality.md`](./01-code-quality.md) |
| **Question-bank, curriculum, or archive changes** | [`03-question-data-integrity.md`](./03-question-data-integrity.md) → [`06-quality-gates.md`](./06-quality-gates.md) |
| **API routes, auth, or image upload/serving** | [`05-security-and-storage.md`](./05-security-and-storage.md) → [`02-architecture.md`](./02-architecture.md) |
| **Database schema, queries, or repository changes** | [`05-security-and-storage.md`](./05-security-and-storage.md) → [`03-question-data-integrity.md`](./03-question-data-integrity.md) |
| **New features or significant refactoring** | [`02-architecture.md`](./02-architecture.md) → [`01-code-quality.md`](./01-code-quality.md) → [`06-quality-gates.md`](./06-quality-gates.md) |
| **Before completing a task or committing** | [`06-quality-gates.md`](./06-quality-gates.md) → [`07-git-workflow.md`](./07-git-workflow.md) |

---

## Recommended Reading Order

1. [`AGENTS.md`](../AGENTS.md) — Project overview, stack, directory layout, and entry workflow.
2. `rules/README.md` (this file) — Identify which rule files apply to your task.
3. Task-specific rules from the table above:
   - [`01-code-quality.md`](./01-code-quality.md) — TypeScript strictness, naming, modularity, and error handling.
   - [`02-architecture.md`](./02-architecture.md) — App Router, Server/Client boundaries, data flow, and shared modules.
   - [`03-question-data-integrity.md`](./03-question-data-integrity.md) — Question JSON schema, `textbookSource` provenance, images, archives, and backups.
   - [`04-ui-ux-accessibility.md`](./04-ui-ux-accessibility.md) — Persian RTL conventions, math/KaTeX rendering, shared UI primitives, and accessibility.
   - [`05-security-and-storage.md`](./05-security-and-storage.md) — Admin auth, API authorization, parameterized libSQL, image binary validation, and secret hygiene.
4. Before finalizing or committing:
   - [`06-quality-gates.md`](./06-quality-gates.md) — Required verification scripts and testing expectations.
   - [`07-git-workflow.md`](./07-git-workflow.md) — Branch rules (`develop` vs `main`), incremental Conventional Commits, and no-push policy.

---

## When to Consult Additional Rules

- If a UI change touches question rendering, explanations, or the Admin Question Editing Studio (`QuestionFormModal`), also read [`03-question-data-integrity.md`](./03-question-data-integrity.md) to preserve Practice/Exam display rules and validation parity.
- If a question-bank change touches image files or DB-backed image URLs, also read [`05-security-and-storage.md`](./05-security-and-storage.md).
- If a change modifies scoring, timers, or client storage (`localStorage` / `sessionStorage`), inspect `tests/exam-engine.test.mjs`, `tests/quiz-modes.test.mjs`, and `tests/scoring-and-review.test.mjs` alongside [`06-quality-gates.md`](./06-quality-gates.md).

---

## Completion Checklist

Before considering any task complete:

1. Verify you are working on `develop` (never commit directly to `main`).
2. Confirm all changes adhere to the applicable rule files above.
3. Run the required checks defined in [`06-quality-gates.md`](./06-quality-gates.md) (`npm test`, `npm run validate:questions`, `npm run typecheck`, `npm run lint`, and `npm run build` for significant changes).
4. Inspect `git status` and `git diff` to ensure no secrets, generated artifacts, or unrelated edits are included.

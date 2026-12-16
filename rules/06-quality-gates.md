# 06 — Quality Gates, Testing & Validation

All commands below were verified against `package.json`. Run them from the repository root (`honaquiz-app`).

---

## 1. Available Verification Commands

| Command | Script | What it checks |
|---|---|---|
| `npm test` | `node --test tests/*.test.mjs` | Runs all 7 unit/integration test suites (`tests/*.test.mjs`). |
| `npm run validate:questions` | `node scripts/validate-questions.mjs` | Validates all question JSON files (counts, metadata, KaTeX syntax, `textbookSource`, image files/dimensions, normalized duplicates & Jaccard similarity). |
| `npm run typecheck` | `tsc --noEmit` | Full TypeScript strict-mode type check across `src/` and `next-env.d.ts`. |
| `npm run lint` | `next lint` | ESLint checks (`next/core-web-vitals`, `next/typescript`). |
| `npm run build` | `next build` | Full Next.js production build, type/lint verification, and route bundling. |

---

## 2. When Targeted vs. Full Checks Are Required

- **Targeted test run** (fast feedback during iteration, e.g., `node --test tests/exam-engine.test.mjs`):
  - Acceptable while developing a focused fix or documentation-adjacent script tweak, **followed by** the full suite before concluding.
- **Docs-only / governance-only changes** (e.g., `rules/*.md`, `AGENTS.md`, `.gitignore`, `.github/workflows/*.yml`):
  - Verify YAML/Markdown integrity, Git branch/status, and run the full check suite when verifying CI parity.
- **Any code change in `src/` or `scripts/`**:
  - Run at minimum: `npm test`, `npm run typecheck`, and `npm run lint`.
  - Also run `npm run build` for App Router, component, API, config, or multi-file changes.
- **Any change to `src/data/**`, `public/images/questions/**`, or question/archive validation**:
  - MUST run `npm run validate:questions` in addition to `npm test`, `npm run typecheck`, and `npm run lint`.

---

## 3. Mandatory Testing & Verification Rules

- **Regression tests:** Add tests in `tests/*.test.mjs` for every non-trivial bug fix and every new piece of business logic, validation, or security check.
- **Never weaken or delete tests** just to make the suite pass.
- **Never suppress or ignore TypeScript/ESLint errors** to pass `typecheck` or `lint`.
- **Never bypass `npm run validate:questions`** or relax duplicate/LaTeX/provenance checks for convenience.
- **Never claim a check passed without actually running it after your final edit.** Report exact commands, observed counts, and any remaining failures accurately.
- **Investigate root causes** when a test or check fails instead of patching unrelated code or masking symptoms.

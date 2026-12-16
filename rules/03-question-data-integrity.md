# 03 — Question Bank Data Integrity

The HonaQuiz question bank (`src/data/questions/*.json`, `src/data/curriculum.ts`, `src/data/registry.ts`, `public/images/questions/**`, and DB `question_records`) is critical educational data. Accuracy and provenance take priority over speed.

---

## 1. Package Organization & IDs

- **Practice packages** (`<subject>-<grade>-pkg-01` .. `pkg-10`):
  - Must match a registered entry in `src/data/curriculum.ts` (`SUBJECT_GRADE_CATEGORIES`) and `src/data/registry.ts` (`PACKAGE_LOADERS`).
  - Each non-konkur JSON file in `src/data/questions/` MUST contain **exactly 25** questions.
- **Konkur packages** (`konkur-<year>` and `konkur-<year>-s2` for multi-session years `1402`–`1404`):
  - Must be non-empty and exclude Farhangian-only booklets (`SOURCE_INVENTORY.md`, `tests/honaquiz.test.mjs`).
- **Question IDs & Uniqueness:**
  - Never alter existing question IDs or package memberships unless executing an explicit, backed-up migration.
  - `type: "original"` questions MUST have globally unique `id` values and must not duplicate or closely match existing original questions (normalized Persian Jaccard similarity `< 0.80` enforced by `scripts/validate-questions.mjs`).
  - `type: "official"` questions MUST have a numeric `examYear` (`1380`–`1420`) and may be intentionally shared between `konkur-*` and subject `*-pkg-*` packages.

---

## 2. Question JSON Structure & Validation Parity

Every `Question` (`src/types/quiz.ts`) requires:

- `id`, `subject` (one of the 10 `SubjectSlug` values), `grade` (`10 | 11 | 12`), `chapter`, `topic`, `type` (`"original" | "official"`), `source`, `text`, `options` (exactly 4 non-empty strings), `correctIndex` (`0 | 1 | 2 | 3`), `explanation` (non-empty), and `validationStatus` (`"verified"` for published JSON files; `"verified" | "pending"` in admin/archive schemas).
- All LaTeX expressions (`$...$`, `$$...$$`) in `text`, `options`, and `explanation` MUST parse cleanly under the shared KaTeX options (`src/lib/math.ts`, `scripts/validate-questions.mjs`).
- Validation rules must remain aligned across:
  1. `scripts/validate-questions.mjs` (`npm run validate:questions`)
  2. `src/lib/question-validation.ts` (`validateQuestionPayloadCore`)
  3. `src/lib/question-bank-archive.ts` (`validateQuestionBankArchive`)
  4. `src/lib/textbook-source.ts` (`validateAndNormalizeTextbookSource`)

---

## 3. Textbook Source Provenance (`textbookSource`)

Strict anti-fabrication rules apply to all `textbookSource` records (`src/lib/textbook-source.ts`, `scripts/audit-textbook-sources.py`):

- **Mapped records** (`status: "mapped"`):
  - Must include `textbookTitle`, valid `subject`, valid `grade`, and at least one of `lessonTitle` or `pageNumber` (integer `1..1000`).
  - `textbookCode`, if present, must match `/^\d{3,10}$/`.
- **Unmapped records** (`status: "unmapped"`):
  - Must be strictly `{ "status": "unmapped" }` with **no** partial fields (`textbookTitle`, `textbookCode`, `subject`, `grade`, `lessonTitle`, `pageNumber`).
- **Mandatory Integrity Rules:**
  - **NEVER** fabricate textbook titles, codes, lesson names, or page numbers.
  - **NEVER** guess or infer an exact `pageNumber` without direct, verified evidence against the official Ministry textbook PDF.
  - Whenever reliable provenance cannot be established, explicitly set `{ "status": "unmapped" }`.
  - **Display Isolation:** `TextbookSourceNotice` is shown only in Practice feedback, post-quiz review, and Admin Studio preview — **never** during an active Exam Mode attempt before submission.

---

## 4. Question Images

- `images`, when present, must be a non-empty array of `QuestionImage` objects with:
  - `src`: either a static path under `/images/questions/...` (existing on disk under `public/images/questions/`) or a DB-backed upload path `/api/question-images/hq-img-<id>.(png|jpg|jpeg|webp)`.
  - `alt`: non-empty descriptive alt text.
  - `width` and `height`: positive integers.
  - `placement`: `"question"` (default) or `"explanation"`.
- If a question ID appears in multiple packages, its canonical `images` signature must stay consistent across packages (`scripts/validate-questions.mjs`).

---

## 5. Backups, Bulk Edits, and Archive Import/Export

- **Never** run bulk edits across question JSON files without first creating a backup (`node scripts/backup-question-bank.mjs`) and understanding all validation invariants.
- Archive exports/imports (`src/lib/question-bank-archive.ts`, `src/lib/question-bank.ts`) use format `"honaquiz-question-bank"` (`schemaVersion: 1`, gzipped JSON):
  - Exports merge base JSON packages with DB `question_records` overrides and canonicalize questions/textbook sources.
  - Imports validate every package and question, create and SHA-256-verify a `pre-import` backup (`question_bank_backups` + best-effort `backups/pre-import/`), and apply override diffs atomically in a single transaction (`replaceAllQuestionRecordsAtomic`).
  - Keep archive round-trip determinism (`canonicalizeQuestion`, `canonicalizeTextbookSource`) intact whenever touching `Question` fields.

---

## 6. Required Verification

After any change to `src/data/questions/*.json`, `src/data/curriculum.ts`, `src/data/registry.ts`, `public/images/questions/**`, or question/archive validation code, you MUST run:

```bash
npm run validate:questions
npm test
```

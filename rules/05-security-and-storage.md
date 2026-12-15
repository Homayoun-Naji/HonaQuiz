# 05 — Security & Storage Standards

These standards protect admin access, database integrity, uploaded/static assets, and environment secrets in **HonaQuiz**.

---

## 1. Admin Authentication & Authorization

- Authentication helpers live in `src/lib/auth.ts`:
  - Passwords are salted (`16` random bytes) and hashed with `crypto.scryptSync`, verified using `crypto.timingSafeEqual`.
  - Session tokens (`hq_admin_session`) are HMAC-SHA256 signed with `ADMIN_SESSION_SECRET`, `httpOnly: true`, `sameSite: "lax"`, `secure: process.env.NODE_ENV === "production"`, `12`-hour TTL.
  - Bootstrap admin accounts start with `must_change_password = 1` and cannot use the bootstrap password as their new password (`src/app/api/admin/change-password/route.ts`).
- **Protecting Admin API Routes:**
  - Every operational `/api/admin/**` route (`stats`, `users`, `reports`, `reports/[id]`, `questions`, `questions/[id]`, `question-images`, `question-bank/export`, `question-bank/import`) MUST call `requireAdminSession()` at the top of the handler and reject with `401` (unauthenticated) or `403` (`mustChangePassword`).
  - Only `/api/admin/login`, `/api/admin/logout`, and `/api/admin/change-password` (which checks `getAdminSession()`) may run without passing `requireAdminSession()`.
- Never weaken auth checks, skip `mustChangePassword`, or bypass `requireAdminSession()` for local dev or CI convenience.

---

## 2. Server-Side Validation & Error Handling

- Client-side validation (such as `QuestionFormModal` diagnostics) is strictly for UX; **all** mutations MUST validate on the server:
  - Question payloads: `validateQuestionPayloadCore` (`src/lib/question-validation.ts`)
  - Textbook provenance: `validateAndNormalizeTextbookSource` (`src/lib/textbook-source.ts`)
  - Archive imports: `parseAndValidateGzipArchive` (`src/lib/question-bank-archive.ts`)
  - Student reports: `isValidReportCategory` + bounded field lengths (`src/app/api/reports/route.ts`)
- Return generic, safe error messages from API routes; never leak stack traces, SQL errors, filesystem paths, or env values to clients.

---

## 3. Environment Variables & Secret Hygiene

- Required/supported environment variables (documented in `.env.example`):
  - `TURSO_DATABASE_URL` (falls back to `file:./honaquiz-local.db` locally when unset)
  - `TURSO_AUTH_TOKEN`
  - `ADMIN_PHONE`
  - `ADMIN_INITIAL_PASSWORD`
  - `ADMIN_SESSION_SECRET`
- **NEVER** hardcode production secrets, commit `.env` or `.env.local`, log credentials/tokens, expose server env vars in `"use client"` bundles, or require production secrets in GitHub Actions PR workflows.

---

## 4. Turso / libSQL Database Access

- Preserve the existing `@libsql/client` architecture in `src/lib/db.ts` and `src/lib/question-bank-repository.ts`:
  - Obtain the client via `ensureSchema()` (single-flight schema initialization + safe idempotent migrations).
  - Always use parameterized queries (`db.execute({ sql: "... ? ...", args: [...] })`)—never interpolate user input into SQL strings.
  - Perform multi-row destructive/replacement writes inside a transaction (`db.transaction("write")` with rollback on error, as in `replaceAllQuestionRecordsAtomic`).
  - Keep `question_records` keyed by composite primary key `(package_id, id)`.

---

## 5. Image Upload Validation, Storage & Serving

- **Upload endpoint** (`src/app/api/admin/question-images/route.ts`) and **image binary parser** (`src/lib/image-assets.ts`, `src/lib/image-assets-server.ts`):
  - Enforce `MAX_UPLOAD_IMAGE_BYTES` (`4 MiB`) and `MAX_IMAGE_DIMENSION` (`10000`).
  - Verify magic bytes and parse intrinsic dimensions (`parseImageBinary`) for **PNG, JPEG, and WebP only**—never trust client-supplied `Content-Type` headers or file extensions.
  - Store uploaded binaries in the `question_image_assets` table in Turso/libSQL with SHA-256 content deduplication (`saveQuestionImageAsset`).
- **Image serving** (`src/app/api/question-images/[filename]/route.ts`):
  - Validate filenames strictly against `^([a-z0-9-]+)\.(png|jpg|jpeg|webp)$`.
  - Serve with exact validated `Content-Type`, `X-Content-Type-Options: nosniff`, `ETag`, and immutable cache headers.
- **Static image safety:**
  - Validate static paths with `isSafeStaticImageSrc` (`src/lib/image-assets.ts`) and `resolvePublicImagePath` (`src/lib/question-bank-archive.ts`) to block path traversal (`..`, `%`, `\`, `\0`) and symbolic links outside `public/images/questions/`.

---

## 6. Archive & Privacy Protections

- Archive imports (`src/app/api/admin/question-bank/import/route.ts`) must enforce stream/body size limits (`MAX_COMPRESSED_ARCHIVE_BYTES = 25 MiB`, `MAX_DECOMPRESSED_ARCHIVE_BYTES = 100 MiB`), gzip signature checks, fatal UTF-8 decoding, and pre-import backup verification.
- Visitor tokens (`honaquiz_visitor_token`) are hashed with SHA-256 before storage in `visitor_tokens`, `visitor_names`, and `question_reports` (`reporter_token_hash`); never store raw visitor tokens in the database or expose private user tables outside admin-authenticated endpoints.
- Preserve Exam Mode answer privacy: `saveCompletedResult` (`src/lib/storage.ts`) must never persist detailed exam answers in `localStorage`.

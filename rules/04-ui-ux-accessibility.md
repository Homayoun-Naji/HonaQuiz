# 04 — UI, UX & Accessibility Standards

These standards preserve the visual identity, Persian RTL ergonomics, mathematical readability, and accessibility of **HonaQuiz (هُنا کوئیز)**.

---

## 1. Persian-First & RTL Layout

- All student-facing and admin-facing copy, labels, errors, and empty states MUST be written in natural, clear Persian (`lang="fa"`, `dir="rtl"` set on `<html>` in `src/app/layout.tsx`).
- Use `toPersianNumber(...)` (`src/data/curriculum.ts`) when displaying counts, question numbers, years, or scores in Persian UI text.
- Preserve the mandatory brand identity and footer disclaimer in `src/components/Footer.tsx` (verified by `tests/honaquiz.test.mjs`).
- Mobile header navigation (`src/components/Header.tsx`) places the menu toggle at the RTL start (right) and centers the brand logo/title cleanly across mobile widths.

---

## 2. Design Tokens, Typography & Surfaces

- **Typography:** `@fontsource/vazirmatn` (weights 400–800 imported in `src/app/globals.css`, configured in `tailwind.config.ts`). Do not add external Google Fonts network requests.
- **Brand Color Tokens (`tailwind.config.ts` & `src/app/globals.css`):**
  - Primary: `#2563EB` (`brand.primary`)
  - Deep: `#1E40AF` (`brand.deep`)
  - Light surface: `#EFF6FF` (`brand.light`)
  - Accent: `#38BDF8` (`brand.accent`)
  - Page background: `#F8FAFC` (`brand.bg`)
  - Primary text: `#0F172A` (`brand.text`)
  - Success: `#16A34A` (`brand.success`)
  - Error: `#DC2626` (`brand.error`)
- **Card Surface:** Use the `.card-surface` utility (`bg-white rounded-2xl border border-slate-200/80 shadow-sm`) for cards and primary panels.
- **Responsive Design:** All views (home, subjects, quiz runner, review, admin studio) must work cleanly from narrow mobile viewports (`360px+`) up to desktop (`max-w-6xl`).

---

## 3. Mathematical Content & KaTeX Directionality

Mathematical expressions require strict bidirectional isolation so RTL page layout never reverses equations, fractions, or symbols:

- Always render mixed Persian/math text via `RichMathText` (`src/components/math/RichMathText.tsx`) and single expressions via `MathRenderer` (`src/components/math/MathRenderer.tsx`).
- Use `shouldUseMathLayout(question.subject)` (`src/lib/math.ts`) to select `"math"` vs `"rtl"` layout (currently enabled for `"math-stats"`).
- Preserve the `.katex` CSS rules in `src/app/globals.css`:
  - `.katex { direction: ltr; unicode-bidi: isolate; }`
  - `.math-block .katex-display { text-align: left; }`
- Keep `MathRenderer` and `RichMathText` safe:
  - `KATEX_OPTIONS.trust` must remain `false`.
  - Malformed LaTeX must render an accessible LTR fallback (`<code>`) rather than throwing and crashing the page.
  - Pure-math lines in `"math"` layout stay `dir="ltr"` and left-aligned, while lines containing Persian prose stay `dir="rtl"` with isolated LTR math islands.

---

## 4. Images & Fullscreen Viewer

- Render question and explanation images exclusively through `QuestionImageGallery` (`src/components/QuestionImageGallery.tsx`) and `QuestionImageViewer` (`src/components/QuestionImageViewer.tsx`):
  - Preserve intrinsic aspect ratios (`width`, `height`, `object-contain`)—never apply fixed-height `object-cover` cropping that cuts off diagrams or text.
  - Pass `unoptimized={image.src.startsWith("/api/")}` on `next/image` for DB-served images.
  - Keep `placement` separation (`"question"` vs `"explanation"`).

---

## 5. Shared UI Primitives, Accessibility & Interaction Feedback

- **Reuse existing UI components** in `src/components/ui/`:
  - `Modal`, `ModalHeader`, `ModalBody`, `ModalFooter` (`src/components/ui/Modal.tsx`) for dialogs—provides portal rendering, `role="dialog"`, `aria-modal="true"`, `lockBodyScroll` / `unlockBodyScroll`, Escape handling, and focus restoration.
  - `ConfirmModal` for destructive or high-impact confirmations.
  - `Dropdown` for accessible custom selects.
- **Keyboard & Focus Management:**
  - Every interactive button/link must have clear `focus-visible:ring-2 focus-visible:ring-[#2563EB]` styles and accessible labels (`aria-label`, `aria-pressed`, `aria-expanded`, `aria-hidden="true"` on decorative icons).
  - Quiz arrow navigation (`src/lib/keyboard-nav.ts`) must respect RTL arrow direction (`ArrowLeft` = next in RTL, `ArrowRight` = previous) and remain suppressed while typing in inputs or when a modal/viewer is open.
- **States & Feedback:**
  - Provide explicit loading, error, and empty states for async fetches and filtered lists.
  - Preserve Quiz Mode isolation: in Exam Mode, never show correctness badges, explanations, or `TextbookSourceNotice` before submission (`QuestionCardContent` with `revealFeedback={false}`).
- Do **not** install new UI component libraries or icon packs without a clear, justified need.

# 07 — Git Workflow & Branch Governance

This document defines the mandatory Git branching, commit, and release rules for **HonaQuiz**.

---

## 1. Long-Lived Branches

The repository maintains exactly **two** long-lived branches:

- **`main`** — Stable branch representing the production-ready state.
- **`develop`** — Active development branch where all day-to-day changes are integrated and verified.

---

## 2. Core Branching Rules

- **All normal development work MUST happen on `develop`** (or short-lived feature/fix branches created from `develop` and merged back into `develop` if needed).
- **Never develop or commit directly on `main`.**
- Before starting any task, check `git branch --show-current` and `git status`. If you are on `main`, switch to `develop` before making changes.
- Production-ready changes reach `main` only through an intentional review and Pull Request from `develop` into `main` after GitHub Actions CI checks pass.

---

## 3. Commit Hygiene & Conventional Commits

- Make small, focused, logically separated commits. Never bundle unrelated changes into one large commit.
- Use **Conventional Commits** (`<type>(<scope>): <summary>`), for example:
  - `feat(quiz): ...`
  - `fix(admin): ...`
  - `refactor(math): ...`
  - `test(archive): ...`
  - `docs(rules): ...`
  - `docs(agents): ...`
  - `chore(git): ...`
  - `ci(github-actions): ...`
- **Before every commit:**
  1. Run `git status` to check untracked and modified files.
  2. Inspect `git diff --cached` to verify only intended changes are staged.
  3. Confirm no secrets (`.env`, `.env.local`), local databases (`*.db`), generated backups (`backups/`), build artifacts (`.next/`), or OS metadata (`*:Zone.Identifier`) are staged.
  4. Run the required quality checks (`rules/06-quality-gates.md`).
- Never create empty commits, never force-push, and never rewrite shared history (`git reset --hard`, `git rebase` on shared branches, `git clean -fd`).
- Never discard or commit unrelated uncommitted user changes already present in the working tree.

---

## 4. Push & Deployment Policy

- **Do NOT run `git push`, publish releases, or merge `develop` into `main`** unless the repository owner explicitly instructs you to do so.

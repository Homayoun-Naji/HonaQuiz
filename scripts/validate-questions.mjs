#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import katex from "katex";

const QUESTIONS_DIR = path.join(process.cwd(), "src", "data", "questions");
const PUBLIC_DIR = path.join(process.cwd(), "public");
const VALID_SUBJECTS = new Set([
  "literary-arts",
  "math-stats",
  "arabic",
  "history",
  "geography",
  "sociology",
  "logic",
  "philosophy",
  "economics",
  "psychology",
]);
const VALID_GRADES = new Set([10, 11, 12]);
const KATEX_MACROS = {
  "\\R": "\\mathbb{R}",
  "\\N": "\\mathbb{N}",
  "\\Z": "\\mathbb{Z}",
  "\\Q": "\\mathbb{Q}",
};

function validateLatexInText(input, label, errors) {
  if (!input || !input.includes("$")) return;
  let i = 0;
  const len = input.length;
  while (i < len) {
    if (input[i] === "\\" && i + 1 < len && input[i + 1] === "$") {
      i += 2;
      continue;
    }
    if (input[i] === "$") {
      const isDisplay = i + 1 < len && input[i + 1] === "$";
      const delim = isDisplay ? "$$" : "$";
      let j = i + delim.length;
      let closeIdx = -1;
      while (j < len) {
        if (input[j] === "\\" && j + 1 < len && input[j + 1] === "$") {
          j += 2;
          continue;
        }
        if (isDisplay ? (input[j] === "$" && input[j + 1] === "$") : (input[j] === "$" && input[j + 1] !== "$")) {
          closeIdx = j;
          break;
        }
        j++;
      }
      if (closeIdx === -1) {
        errors.push(`${label}: unclosed ${delim} math delimiter.`);
        return;
      }
      const expr = input.slice(i + delim.length, closeIdx).trim();
      if (!expr) {
        errors.push(`${label}: empty math expression.`);
      } else {
        try {
          katex.renderToString(expr, {
            displayMode: isDisplay,
            throwOnError: true,
            trust: false,
            strict: false,
            macros: KATEX_MACROS,
          });
        } catch (err) {
          errors.push(`${label}: invalid LaTeX "${expr}": ${err.message}`);
        }
      }
      i = closeIdx + delim.length;
      continue;
    }
    i++;
  }
}

function normalizePersian(text) {
  return text
    .replace(/[\u064B-\u065F\u0670\u200C]/g, "")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[«»"'.،؛؟!:()\-—]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function jaccardSimilarity(a, b) {
  const setA = new Set(a.split(" ").filter((w) => w.length > 2));
  const setB = new Set(b.split(" ").filter((w) => w.length > 2));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection++;
  }
  return intersection / (setA.size + setB.size - intersection);
}

const files = fs.existsSync(QUESTIONS_DIR)
  ? fs.readdirSync(QUESTIONS_DIR).filter((f) => f.endsWith(".json"))
  : [];

let totalQuestions = 0;
let totalImageRefs = 0;
const seenOriginalIds = new Set();
const seenNormalizedOriginal = new Map();
const canonicalImagesById = new Map();
const errors = [];

for (const file of files) {
  const filePath = path.join(QUESTIONS_DIR, file);
  const questions = JSON.parse(fs.readFileSync(filePath, "utf-8"));
  const isKonkurFile = file.startsWith("konkur-");

  if (!Array.isArray(questions)) {
    errors.push(`${file}: root must be an array.`);
    continue;
  }

  if (!isKonkurFile && questions.length !== 25) {
    errors.push(`${file}: practice package must contain exactly 25 questions (found ${questions.length}).`);
  }
  if (isKonkurFile && questions.length === 0) {
    errors.push(`${file}: konkur package cannot be empty.`);
  }

  const localIds = new Set();

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    totalQuestions++;

    if (!q.id || localIds.has(q.id)) {
      errors.push(`${file}[${i}]: duplicate or missing id within file "${q.id}".`);
    }
    localIds.add(q.id);

    // Original questions must be globally unique; official questions may be intentionally reused across konkur-* and *-pkg-*
    if (q.type === "original") {
      if (seenOriginalIds.has(q.id)) {
        errors.push(`${file}[${i}]: duplicate original question id "${q.id}".`);
      }
      seenOriginalIds.add(q.id);
    }

    if (!VALID_SUBJECTS.has(q.subject)) {
      errors.push(`${q.id}: invalid subject "${q.subject}".`);
    }
    if (!VALID_GRADES.has(q.grade)) {
      errors.push(`${q.id}: invalid grade "${q.grade}".`);
    }
    if (!q.chapter || !q.topic || !q.source || !q.text || !q.explanation) {
      errors.push(`${q.id}: missing required metadata or text/explanation.`);
    }
    validateLatexInText(q.text, `${q.id}.text`, errors);
    validateLatexInText(q.explanation, `${q.id}.explanation`, errors);
    if (!Array.isArray(q.options) || q.options.length !== 4 || q.options.some((o) => !o || !o.trim())) {
      errors.push(`${q.id}: must have exactly 4 non-empty options.`);
    } else {
      q.options.forEach((opt, oi) => validateLatexInText(opt, `${q.id}.options[${oi}]`, errors));
    }
    if (![0, 1, 2, 3].includes(q.correctIndex)) {
      errors.push(`${q.id}: correctIndex must be 0, 1, 2, or 3.`);
    }
    if (q.validationStatus !== "verified") {
      errors.push(`${q.id}: unverified question cannot be published.`);
    }
    if (q.type === "official" && (!q.examYear || typeof q.examYear !== "number")) {
      errors.push(`${q.id}: official question must include numeric examYear.`);
    }
    if (q.type !== "official" && q.type !== "original") {
      errors.push(`${q.id}: invalid question type "${q.type}".`);
    }

    if (q.textbookSource !== undefined) {
      const tb = q.textbookSource;
      if (!tb || typeof tb !== "object" || Array.isArray(tb)) {
        errors.push(`${q.id}: textbookSource must be an object.`);
      } else if (tb.status === "unmapped") {
        const hasStray =
          tb.textbookTitle ||
          tb.textbookCode ||
          tb.subject !== undefined ||
          tb.grade !== undefined ||
          tb.lessonTitle ||
          tb.pageNumber !== undefined;
        if (hasStray) {
          errors.push(`${q.id}: unmapped textbookSource must not contain partial fields.`);
        }
      } else if (tb.status === "mapped") {
        if (!tb.textbookTitle || typeof tb.textbookTitle !== "string" || !tb.textbookTitle.trim()) {
          errors.push(`${q.id}: mapped textbookSource requires textbookTitle.`);
        }
        if (tb.textbookCode !== undefined && (typeof tb.textbookCode !== "string" || !/^\d{3,10}$/.test(tb.textbookCode))) {
          errors.push(`${q.id}: invalid textbookCode "${tb.textbookCode}".`);
        }
        if (!VALID_SUBJECTS.has(tb.subject)) {
          errors.push(`${q.id}: invalid textbookSource.subject "${tb.subject}".`);
        }
        if (!VALID_GRADES.has(tb.grade)) {
          errors.push(`${q.id}: invalid textbookSource.grade "${tb.grade}".`);
        }
        const hasLesson = typeof tb.lessonTitle === "string" && tb.lessonTitle.trim().length > 0;
        const hasPage = tb.pageNumber !== undefined;
        if (hasPage && (!Number.isInteger(tb.pageNumber) || tb.pageNumber <= 0 || tb.pageNumber > 1000)) {
          errors.push(`${q.id}: invalid textbookSource.pageNumber "${tb.pageNumber}".`);
        }
        if (!hasLesson && !hasPage) {
          errors.push(`${q.id}: mapped textbookSource must include lessonTitle or pageNumber.`);
        }
      } else {
        errors.push(`${q.id}: textbookSource.status must be "mapped" or "unmapped".`);
      }
    }

    if (q.images !== undefined) {
      if (!Array.isArray(q.images) || q.images.length === 0) {
        errors.push(`${q.id}: images field must be a non-empty array when defined.`);
      } else {
        const srcs = [];
        for (const img of q.images) {
          totalImageRefs++;
          if (!img || typeof img.src !== "string" || !img.src.startsWith("/images/questions/")) {
            errors.push(`${q.id}: invalid image src "${img?.src}".`);
          } else {
            const diskPath = path.join(PUBLIC_DIR, img.src.replace(/^\/+/, ""));
            if (!fs.existsSync(diskPath)) {
              errors.push(`${q.id}: missing image file on disk "${img.src}".`);
            }
          }
          if (!img?.alt || typeof img.alt !== "string" || !img.alt.trim()) {
            errors.push(`${q.id}: image alt text must be non-empty.`);
          }
          if (!Number.isInteger(img?.width) || img.width <= 0 || !Number.isInteger(img?.height) || img.height <= 0) {
            errors.push(`${q.id}: image width and height must be positive integers.`);
          }
          srcs.push(img?.src ?? "");
        }
        const sig = srcs.join("|");
        if (canonicalImagesById.has(q.id) && canonicalImagesById.get(q.id) !== sig) {
          errors.push(`${q.id}: inconsistent canonical image assets across packages.`);
        }
        canonicalImagesById.set(q.id, sig);
      }
    }

    if (q.type === "original") {
      const norm = normalizePersian(q.text);
      if (seenNormalizedOriginal.has(norm)) {
        errors.push(`${q.id}: exact normalized duplicate of ${seenNormalizedOriginal.get(norm)}.`);
      } else {
        for (const [prevNorm, prevId] of seenNormalizedOriginal.entries()) {
          if (jaccardSimilarity(norm, prevNorm) >= 0.8) {
            errors.push(`${q.id}: high semantic/lexical similarity (>=0.80) with ${prevId}.`);
          }
        }
        seenNormalizedOriginal.set(norm, q.id);
      }
    }
  }
}

if (errors.length > 0) {
  console.error("Question bank validation FAILED:\n" + errors.map((e) => ` - ${e}`).join("\n"));
  process.exit(1);
}

console.log(`Validated ${files.length} package(s), ${totalQuestions} total question entries, ${totalImageRefs} image reference(s) (${canonicalImagesById.size} canonical). 0 errors, 0 duplicates.`);

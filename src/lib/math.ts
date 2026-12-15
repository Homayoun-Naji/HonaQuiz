import katex, { type KatexOptions } from "katex";
import type { SubjectSlug } from "@/types/quiz";

export type MathSegment =
  | { type: "text"; content: string }
  | { type: "inline-math"; content: string }
  | { type: "display-math"; content: string };

export interface RenderedMathResult {
  ok: boolean;
  html?: string;
  error?: string;
}

/**
 * Subjects whose question statements and answer options follow quantitative
 * left-aligned / mathematical notation layout by default.
 * Centralized here so future STEM/math subjects opt in via one registry set.
 */
const MATH_LAYOUT_SUBJECTS = new Set<string>(["math-stats"]);

export function shouldUseMathLayout(subject?: SubjectSlug | string): boolean {
  return Boolean(subject && MATH_LAYOUT_SUBJECTS.has(subject));
}

/**
 * Shared KaTeX configuration.
 * - `trust: false` blocks unsafe commands/protocols (\htmlData, javascript: URLs, etc.).
 * - `throwOnError: true` lets our wrapper catch failures explicitly and render an
 *   accessible fallback while logging issues during development / validation.
 */
export const KATEX_OPTIONS: Readonly<KatexOptions> = {
  trust: false,
  strict: "warn",
  output: "htmlAndMathml",
  throwOnError: true,
  macros: {
    "\\R": "\\mathbb{R}",
    "\\N": "\\mathbb{N}",
    "\\Z": "\\mathbb{Z}",
    "\\Q": "\\mathbb{Q}",
  },
};

export function hasMathSyntax(input: string): boolean {
  return input.includes("$");
}

/**
 * Parses mixed plain text, inline math ($...$), and block/display math ($$...$$).
 * Supports escaped literal dollars (`\$`). Any unclosed delimiter is preserved as
 * plain text rather than swallowing the remainder of the string.
 */
export function parseMathContent(input: string): MathSegment[] {
  if (!input) return [];
  if (!hasMathSyntax(input)) {
    return [{ type: "text", content: input }];
  }

  const segments: MathSegment[] = [];
  let textBuf = "";
  let i = 0;
  const len = input.length;

  const flushText = () => {
    if (textBuf.length > 0) {
      segments.push({ type: "text", content: textBuf });
      textBuf = "";
    }
  };

  while (i < len) {
    // Handle escaped \$
    if (input[i] === "\\" && i + 1 < len && input[i + 1] === "$") {
      textBuf += "$";
      i += 2;
      continue;
    }

    if (input[i] === "$") {
      // Display math: $$...$$
      if (i + 1 < len && input[i + 1] === "$") {
        const closeIdx = findClosingDelimiter(input, i + 2, "$$");
        if (closeIdx !== -1) {
          flushText();
          const expr = input.slice(i + 2, closeIdx).trim();
          if (expr.length > 0) {
            segments.push({ type: "display-math", content: expr });
          }
          i = closeIdx + 2;
          continue;
        }
        // Unclosed $$; treat literally
        textBuf += "$$";
        i += 2;
        continue;
      }

      // Inline math: $...$
      const closeIdx = findClosingDelimiter(input, i + 1, "$");
      if (closeIdx !== -1) {
        const expr = input.slice(i + 1, closeIdx);
        // Empty `$$` handled above; non-empty single-delimiter inline math
        if (expr.trim().length > 0) {
          flushText();
          segments.push({ type: "inline-math", content: expr.trim() });
          i = closeIdx + 1;
          continue;
        }
      }

      // Unclosed single $; keep literal
      textBuf += "$";
      i += 1;
      continue;
    }

    textBuf += input[i];
    i += 1;
  }

  flushText();
  return segments;
}

function findClosingDelimiter(
  input: string,
  startIdx: number,
  delimiter: "$" | "$$"
): number {
  let j = startIdx;
  const len = input.length;

  while (j < len) {
    if (input[j] === "\\" && j + 1 < len && input[j + 1] === "$") {
      j += 2;
      continue;
    }
    if (delimiter === "$$") {
      if (input[j] === "$" && j + 1 < len && input[j + 1] === "$") {
        return j;
      }
    } else {
      if (input[j] === "$" && input[j + 1] !== "$") {
        return j;
      }
    }
    j += 1;
  }

  return -1;
}

export function renderLatexToHtml(
  latex: string,
  displayMode = false
): RenderedMathResult {
  try {
    const html = katex.renderToString(latex, {
      ...KATEX_OPTIONS,
      displayMode,
    });
    return { ok: true, html };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid LaTeX expression";
    if (process.env.NODE_ENV !== "production") {
      console.warn(`[MathRenderer] Failed to parse LaTeX "${latex}": ${message}`);
    }
    return { ok: false, error: message };
  }
}

export interface LatexValidationIssue {
  expression: string;
  displayMode: boolean;
  message: string;
}

/**
 * Validates all inline ($...$) and block ($$...$$) LaTeX expressions in a text
 * string using the shared KaTeX options, returning any delimiter or parse errors.
 */
export function validateLatexExpressions(input: string): LatexValidationIssue[] {
  if (!input || !input.includes("$")) return [];

  const issues: LatexValidationIssue[] = [];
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
      const closeIdx = findClosingDelimiter(input, i + delim.length, delim);

      if (closeIdx === -1) {
        issues.push({
          expression: input.slice(i),
          displayMode: isDisplay,
          message: `علامت ${delim} بسته نشده است.`,
        });
        break;
      }

      const expr = input.slice(i + delim.length, closeIdx).trim();
      if (!expr) {
        issues.push({
          expression: delim + delim,
          displayMode: isDisplay,
          message: "عبارت ریاضی داخل دلار خالی است.",
        });
      } else {
        const rendered = renderLatexToHtml(expr, isDisplay);
        if (!rendered.ok) {
          issues.push({
            expression: expr,
            displayMode: isDisplay,
            message: rendered.error || "خطای نحوی در فرمول LaTeX.",
          });
        }
      }

      i = closeIdx + delim.length;
      continue;
    }

    i += 1;
  }

  return issues;
}

const PERSIAN_OR_ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

/**
 * Returns true if a string (outside math expressions) contains Persian/Arabic prose.
 */
export function containsRtlProse(input: string): boolean {
  const withoutMath = parseMathContent(input)
    .filter((seg) => seg.type === "text")
    .map((seg) => seg.content)
    .join(" ");
  return PERSIAN_OR_ARABIC_RE.test(withoutMath);
}

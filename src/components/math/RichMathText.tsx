"use client";

import { Fragment, useMemo } from "react";
import { MathRenderer } from "@/components/math/MathRenderer";
import { containsRtlProse, parseMathContent, type MathSegment } from "@/lib/math";

export interface RichMathTextProps {
  text: string;
  /**
   * "rtl": standard RTL prose flow (default for non-math subjects).
   * "math": left-aligned layout tailored for mathematical stems/options/solutions,
   *         keeping embedded Persian prose in readable RTL while isolating math LTR.
   */
  layout?: "rtl" | "math";
  className?: string;
}

interface LineBlock {
  segments: MathSegment[];
  isDisplayOnly: boolean;
  hasRtl: boolean;
}

const PERSIAN_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

function splitIntoLineBlocks(segments: MathSegment[]): LineBlock[] {
  // First split text segments on explicit newlines so multi-line proofs/lists
  // align properly per line while keeping display-math blocks intact.
  const lines: MathSegment[][] = [[]];

  for (const seg of segments) {
    if (seg.type === "display-math") {
      if (lines[lines.length - 1].length > 0) {
        lines.push([]);
      }
      lines[lines.length - 1].push(seg);
      lines.push([]);
      continue;
    }

    if (seg.type === "inline-math") {
      lines[lines.length - 1].push(seg);
      continue;
    }

    const parts = seg.content.split("\n");
    parts.forEach((part, idx) => {
      if (part.length > 0) {
        lines[lines.length - 1].push({ type: "text", content: part });
      }
      if (idx < parts.length - 1) {
        lines.push([]);
      }
    });
  }

  return lines
    .filter((line) => line.length > 0)
    .map((line) => {
      const isDisplayOnly =
        line.length === 1 && line[0].type === "display-math";
      const hasRtl = line.some(
        (s) => s.type === "text" && PERSIAN_CHAR_RE.test(s.content)
      );
      return { segments: line, isDisplayOnly, hasRtl };
    });
}

/**
 * Reusable component for rendering ordinary text mixed with inline ($...$) and
 * block ($$...$$) LaTeX mathematics, handling RTL Persian prose alongside LTR math.
 */
export function RichMathText({
  text,
  layout = "rtl",
  className = "",
}: RichMathTextProps) {
  const blocks = useMemo(() => {
    const parsed = parseMathContent(text);
    return splitIntoLineBlocks(parsed);
  }, [text]);

  const isSingleSimpleLine =
    blocks.length === 1 && !blocks[0].isDisplayOnly && layout === "rtl";

  if (isSingleSimpleLine) {
    return (
      <span className={className}>
        {blocks[0].segments.map((seg, idx) =>
          seg.type === "text" ? (
            <Fragment key={idx}>{seg.content}</Fragment>
          ) : (
            <MathRenderer
              key={idx}
              latex={seg.content}
              displayMode={seg.type === "display-math"}
            />
          )
        )}
      </span>
    );
  }

  // Single-line pure math option / expression in math layout -> inline/left LTR
  if (
    layout === "math" &&
    blocks.length === 1 &&
    !blocks[0].isDisplayOnly &&
    !containsRtlProse(text)
  ) {
    return (
      <span dir="ltr" className={`inline-block text-left [unicode-bidi:isolate] ${className}`}>
        {blocks[0].segments.map((seg, idx) =>
          seg.type === "text" ? (
            <Fragment key={idx}>{seg.content}</Fragment>
          ) : (
            <MathRenderer key={idx} latex={seg.content} displayMode={false} />
          )
        )}
      </span>
    );
  }

  const containerAlign =
    blocks.some((b) => b.hasRtl) || layout !== "math"
      ? "text-right"
      : "text-left";

  return (
    <div className={`space-y-2 ${containerAlign} ${className}`}>
      {blocks.map((block, bIdx) => {
        if (block.isDisplayOnly) {
          return (
            <MathRenderer
              key={bIdx}
              latex={block.segments[0].content}
              displayMode={true}
            />
          );
        }

        // Keep lines with Persian prose RTL-ordered and right-aligned so inline
        // LTR math islands sit naturally within Persian sentences; pure-math
        // lines in math layout remain strictly LTR & left-aligned.
        const lineDir =
          layout === "math" ? (block.hasRtl ? "rtl" : "ltr") : "rtl";
        const lineAlign = block.hasRtl
          ? "text-right"
          : layout === "math"
            ? "text-left"
            : "text-right";

        return (
          <div key={bIdx} dir={lineDir} className={lineAlign}>
            {block.segments.map((seg, sIdx) =>
              seg.type === "text" ? (
                <Fragment key={sIdx}>{seg.content}</Fragment>
              ) : (
                <MathRenderer
                  key={sIdx}
                  latex={seg.content}
                  displayMode={seg.type === "display-math"}
                />
              )
            )}
          </div>
        );
      })}
    </div>
  );
}

"use client";

import { useMemo } from "react";
import { renderLatexToHtml } from "@/lib/math";

interface MathRendererProps {
  latex: string;
  displayMode?: boolean;
  className?: string;
}

/**
 * Renders a single LaTeX mathematical expression using KaTeX in an isolated LTR
 * container. Never throws or hides malformed input: falls back to readable code.
 */
export function MathRenderer({
  latex,
  displayMode = false,
  className = "",
}: MathRendererProps) {
  const rendered = useMemo(
    () => renderLatexToHtml(latex, displayMode),
    [latex, displayMode]
  );

  if (!rendered.ok || !rendered.html) {
    if (displayMode) {
      return (
        <div
          dir="ltr"
          className={`my-2 rounded-lg border border-red-200 bg-red-50/70 px-3 py-2 text-left text-xs text-red-700 font-mono overflow-x-auto ${className}`}
          title={rendered.error}
        >
          <code>{latex}</code>
        </div>
      );
    }

    return (
      <code
        dir="ltr"
        className={`inline-block rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-700 font-mono [unicode-bidi:isolate] ${className}`}
        title={rendered.error}
      >
        {latex}
      </code>
    );
  }

  if (displayMode) {
    return (
      <div
        dir="ltr"
        className={`math-block text-left overflow-x-auto py-1 [unicode-bidi:isolate] ${className}`}
        dangerouslySetInnerHTML={{ __html: rendered.html }}
      />
    );
  }

  return (
    <span
      dir="ltr"
      className={`math-inline inline-block align-baseline mx-0.5 [unicode-bidi:isolate] ${className}`}
      dangerouslySetInnerHTML={{ __html: rendered.html }}
    />
  );
}

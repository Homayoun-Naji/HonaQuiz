"use client";

import { BookOpen } from "lucide-react";
import { formatQuestionTextbookSource } from "@/data/curriculum";
import type { QuestionTextbookSource } from "@/types/quiz";

interface TextbookSourceNoticeProps {
  textbookSource?: QuestionTextbookSource | null;
  className?: string;
}

/**
 * Displays verified textbook provenance inside explanation/review surfaces.
 * Renders nothing when the question's textbook mapping is missing or unmapped.
 */
export function TextbookSourceNotice({
  textbookSource,
  className = "",
}: TextbookSourceNoticeProps) {
  const formatted = formatQuestionTextbookSource(textbookSource);
  if (!formatted) return null;

  return (
    <div
      className={`flex items-start gap-2 rounded-lg bg-white/85 border border-blue-200/80 px-3 py-2 text-xs text-[#1E40AF] ${className}`}
    >
      <BookOpen
        className="w-4 h-4 shrink-0 mt-0.5 text-[#2563EB]"
        aria-hidden="true"
      />
      <span className="font-medium leading-relaxed">{formatted}</span>
    </div>
  );
}

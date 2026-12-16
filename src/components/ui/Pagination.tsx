"use client";

import { useMemo } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { toPersianNumber } from "@/data/curriculum";
import { buildPaginationRange, clampPage } from "@/lib/pagination";

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  ariaLabel?: string;
  disabled?: boolean;
  variant?: "card" | "inline";
  className?: string;
}

export function Pagination({
  currentPage,
  totalPages,
  onPageChange,
  ariaLabel = "صفحه‌بندی",
  disabled = false,
  variant = "card",
  className = "",
}: PaginationProps) {
  const safeTotal = Math.max(1, Math.floor(totalPages) || 1);
  const safePage = clampPage(currentPage, safeTotal);

  const desktopPages = useMemo(
    () => buildPaginationRange(safePage, safeTotal, 7),
    [safePage, safeTotal]
  );
  const mobilePages = useMemo(
    () => buildPaginationRange(safePage, safeTotal, 5),
    [safePage, safeTotal]
  );

  if (safeTotal <= 1) {
    return null;
  }

  const containerClass =
    variant === "card"
      ? "card-surface p-3.5 sm:p-4"
      : "p-4 border-t border-slate-100";

  const goTo = (nextPage: number) => {
    if (disabled) return;
    const clamped = clampPage(nextPage, safeTotal);
    if (clamped !== safePage) {
      onPageChange(clamped);
    }
  };

  return (
    <nav
      aria-label={ariaLabel}
      className={`${containerClass} ${className}`.trim()}
    >
      {/* Mobile Layout (compact, overflow-safe on 360px+) */}
      <div className="sm:hidden space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={safePage <= 1 || disabled}
            onClick={() => goTo(safePage - 1)}
            aria-label="صفحه قبلی"
            className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed px-3 py-2 text-xs font-semibold text-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] shrink-0"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
            <span>قبلی</span>
          </button>

          <span className="text-xs font-semibold text-slate-600 tabular-nums text-center">
            صفحه{" "}
            <strong className="text-[#0F172A]">
              {toPersianNumber(safePage)}
            </strong>{" "}
            از{" "}
            <strong className="text-[#0F172A]">
              {toPersianNumber(safeTotal)}
            </strong>
          </span>

          <button
            type="button"
            disabled={safePage >= safeTotal || disabled}
            onClick={() => goTo(safePage + 1)}
            aria-label="صفحه بعدی"
            className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed px-3 py-2 text-xs font-semibold text-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] shrink-0"
          >
            <span>بعدی</span>
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {safeTotal >= 3 && (
          <div className="flex items-center justify-center gap-1 flex-wrap">
            {mobilePages.map((pageItem, idx) =>
              pageItem === "ellipsis" ? (
                <span
                  key={`m-ellipsis-${idx}`}
                  aria-hidden="true"
                  className="px-1.5 text-xs text-slate-400 select-none"
                >
                  …
                </span>
              ) : (
                <button
                  key={`m-page-${pageItem}`}
                  type="button"
                  disabled={disabled}
                  aria-label={`صفحه ${toPersianNumber(pageItem)}`}
                  aria-current={pageItem === safePage ? "page" : undefined}
                  onClick={() => goTo(pageItem)}
                  className={`min-w-[34px] h-8 px-2 rounded-lg text-xs font-semibold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                    pageItem === safePage
                      ? "bg-[#2563EB] text-white shadow-sm"
                      : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {toPersianNumber(pageItem)}
                </button>
              )
            )}
          </div>
        )}
      </div>

      {/* Tablet & Desktop Layout */}
      <div className="hidden sm:flex items-center justify-between gap-3">
        <button
          type="button"
          disabled={safePage <= 1 || disabled}
          onClick={() => goTo(safePage - 1)}
          aria-label="صفحه قبلی"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] shrink-0"
        >
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
          <span>صفحه قبلی</span>
        </button>

        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {desktopPages.map((pageItem, idx) =>
            pageItem === "ellipsis" ? (
              <span
                key={`d-ellipsis-${idx}`}
                aria-hidden="true"
                className="px-2 text-xs text-slate-400 select-none"
              >
                …
              </span>
            ) : (
              <button
                key={`d-page-${pageItem}`}
                type="button"
                disabled={disabled}
                aria-label={`صفحه ${toPersianNumber(pageItem)}`}
                aria-current={pageItem === safePage ? "page" : undefined}
                onClick={() => goTo(pageItem)}
                className={`min-w-[36px] h-9 px-2.5 rounded-xl text-xs sm:text-sm font-semibold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  pageItem === safePage
                    ? "bg-[#2563EB] text-white shadow-sm"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {toPersianNumber(pageItem)}
              </button>
            )
          )}
        </div>

        <button
          type="button"
          disabled={safePage >= safeTotal || disabled}
          onClick={() => goTo(safePage + 1)}
          aria-label="صفحه بعدی"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] shrink-0"
        >
          <span>صفحه بعدی</span>
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}

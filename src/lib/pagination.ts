export type PaginationToken = number | "ellipsis";

export function clampPage(page: number, totalPages: number): number {
  const safeTotal = Math.max(1, Math.floor(totalPages) || 1);
  const safePage = Math.floor(page) || 1;
  return Math.max(1, Math.min(safeTotal, safePage));
}

export function buildPaginationRange(
  currentPage: number,
  totalPages: number,
  maxVisible = 7
): PaginationToken[] {
  const safeTotal = Math.max(1, Math.floor(totalPages) || 1);
  const safeCurrent = clampPage(currentPage, safeTotal);

  if (safeTotal <= maxVisible) {
    return Array.from({ length: safeTotal }, (_, i) => i + 1);
  }

  // Compact 5-slot layout for narrow mobile viewports:
  // e.g. [1, 2, 3, "...", 10] or [1, "...", 5, "...", 10] or [1, "...", 8, 9, 10]
  if (maxVisible <= 5) {
    if (safeCurrent <= 2) {
      return [1, 2, 3, "ellipsis", safeTotal];
    }
    if (safeCurrent >= safeTotal - 1) {
      return [1, "ellipsis", safeTotal - 2, safeTotal - 1, safeTotal];
    }
    return [1, "ellipsis", safeCurrent, "ellipsis", safeTotal];
  }

  const pages: PaginationToken[] = [1];
  const start = Math.max(2, safeCurrent - 1);
  const end = Math.min(safeTotal - 1, safeCurrent + 1);

  if (start > 2) pages.push("ellipsis");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < safeTotal - 1) pages.push("ellipsis");
  pages.push(safeTotal);
  return pages;
}

export function paginateArray<T>(
  items: readonly T[],
  page: number,
  pageSize: number
): {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
} {
  const safeSize = Math.max(1, Math.floor(pageSize) || 1);
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const safePage = clampPage(page, totalPages);
  const start = (safePage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages,
  };
}

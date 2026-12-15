export interface ArrowNavigationParams {
  key: string;
  currentIndex: number;
  totalQuestions: number;
}

/**
 * Resolves next question index for horizontal arrow keys:
 * - ArrowLeft  -> Next question (currentIndex + 1)
 * - ArrowRight -> Previous question (currentIndex - 1)
 * Returns null if the key is unrelated or at a boundary.
 */
export function resolveQuizArrowNavigation({
  key,
  currentIndex,
  totalQuestions,
}: ArrowNavigationParams): number | null {
  if (totalQuestions <= 1) return null;

  if (key === "ArrowLeft") {
    return currentIndex < totalQuestions - 1 ? currentIndex + 1 : null;
  }

  if (key === "ArrowRight") {
    return currentIndex > 0 ? currentIndex - 1 : null;
  }

  return null;
}

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

const INTERACTIVE_ARROW_ROLES = new Set([
  "menu",
  "menubar",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "listbox",
  "option",
  "combobox",
  "slider",
  "spinbutton",
  "tab",
  "tablist",
  "tree",
  "treeitem",
  "grid",
  "dialog",
  "alertdialog",
]);

export interface MinimalElementLike {
  tagName?: string;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => MinimalElementLike | null;
}

export interface MinimalKeyEventLike {
  key: string;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  target?: MinimalElementLike | EventTarget | null;
}

/**
 * Checks whether a DOM target (or active element) owns arrow-key interaction
 * (form inputs, contenteditable regions, selects, menus, listboxes, or dialogs).
 */
export function isArrowKeyConflictElement(
  el: MinimalElementLike | EventTarget | null | undefined
): boolean {
  if (!el) return false;
  const elem = el as MinimalElementLike;

  const tag = typeof elem.tagName === "string" ? elem.tagName.toUpperCase() : "";
  if (EDITABLE_TAGS.has(tag)) return true;
  if (elem.isContentEditable) return true;

  if (typeof elem.getAttribute === "function") {
    const ce = elem.getAttribute("contenteditable");
    if (ce !== null && ce !== "false") return true;

    const role = elem.getAttribute("role");
    if (role && INTERACTIVE_ARROW_ROLES.has(role.toLowerCase())) return true;

    const hasPopup = elem.getAttribute("aria-haspopup");
    const expanded = elem.getAttribute("aria-expanded");
    if (hasPopup && expanded === "true") return true;
  }

  if (typeof elem.closest === "function") {
    const selector =
      'input, textarea, select, [contenteditable]:not([contenteditable="false"]), ' +
      '[role="menu"], [role="menubar"], [role="menuitem"], [role="listbox"], [role="option"], ' +
      '[role="combobox"], [role="slider"], [role="spinbutton"], [role="tab"], [role="tablist"], ' +
      '[role="tree"], [role="grid"], [role="dialog"], [role="alertdialog"], [aria-modal="true"], ' +
      '[data-dropdown-portal="true"]';
    if (elem.closest(selector)) return true;
  }

  return false;
}

/**
 * Determines whether a keydown event should trigger quiz question navigation.
 */
export function shouldHandleQuestionArrowShortcut(
  event: MinimalKeyEventLike,
  options?: {
    hasBlockingOverlay?: boolean;
    activeElement?: MinimalElementLike | EventTarget | null;
  }
): boolean {
  if (event.defaultPrevented) return false;
  if (event.isComposing) return false;
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return false;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return false;
  }
  if (options?.hasBlockingOverlay) return false;

  if (isArrowKeyConflictElement(event.target)) return false;
  if (isArrowKeyConflictElement(options?.activeElement)) return false;

  return true;
}

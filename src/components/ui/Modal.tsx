"use client";

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

let openModalCount = 0;
let previousBodyOverflow = "";
let previousHtmlOverflow = "";
let previousBodyPaddingInlineEnd = "";

export function lockBodyScroll() {
  if (typeof document === "undefined") return;
  if (openModalCount === 0) {
    previousBodyOverflow = document.body.style.overflow;
    previousHtmlOverflow = document.documentElement.style.overflow;
    previousBodyPaddingInlineEnd = document.body.style.paddingInlineEnd;

    const scrollbarWidth =
      window.innerWidth - document.documentElement.clientWidth;
    if (scrollbarWidth > 0) {
      const currentPadding =
        parseFloat(window.getComputedStyle(document.body).paddingInlineEnd) || 0;
      document.body.style.paddingInlineEnd = `${currentPadding + scrollbarWidth}px`;
    }

    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
  }
  openModalCount++;
}

export function unlockBodyScroll() {
  if (typeof document === "undefined") return;
  openModalCount = Math.max(0, openModalCount - 1);
  if (openModalCount === 0) {
    document.documentElement.style.overflow = previousHtmlOverflow;
    document.body.style.overflow = previousBodyOverflow;
    document.body.style.paddingInlineEnd = previousBodyPaddingInlineEnd;
  }
}

export type ModalSize = "sm" | "md" | "lg" | "xl" | "2xl";

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-2xl",
  "2xl": "max-w-6xl",
};

interface ModalProps {
  open: boolean;
  onClose: () => void;
  size?: ModalSize;
  closeOnOverlayClick?: boolean;
  closeOnEscape?: boolean;
  ariaLabelledBy?: string;
  ariaLabel?: string;
  children: ReactNode;
}

const subscribeNoop = () => () => {};

export function Modal({
  open,
  onClose,
  size = "md",
  closeOnOverlayClick = true,
  closeOnEscape = true,
  ariaLabelledBy,
  ariaLabel,
  children,
}: ModalProps) {
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
  const overlayRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const mouseDownOnOverlayRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    lockBodyScroll();

    // Focus panel if focus is not already inside it
    const raf = window.requestAnimationFrame(() => {
      if (panelRef.current && !panelRef.current.contains(document.activeElement)) {
        panelRef.current.focus({ preventScroll: true });
      }
    });

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && closeOnEscape && !e.defaultPrevented) {
        e.preventDefault();
        onCloseRef.current();
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener("keydown", handleKeyDown);
      unlockBodyScroll();
      if (previouslyFocused && typeof previouslyFocused.focus === "function") {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open, closeOnEscape]);

  if (!open || !mounted) return null;

  return createPortal(
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={ariaLabelledBy}
      aria-label={ariaLabel}
      dir="rtl"
      onMouseDown={(e) => {
        mouseDownOnOverlayRef.current = e.target === overlayRef.current;
      }}
      onClick={(e) => {
        if (
          closeOnOverlayClick &&
          mouseDownOnOverlayRef.current &&
          e.target === overlayRef.current
        ) {
          onClose();
        }
        mouseDownOnOverlayRef.current = false;
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 overflow-y-auto transition-opacity duration-150"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${SIZE_CLASSES[size]} bg-white rounded-2xl shadow-xl border border-slate-200 my-auto max-h-[90vh] flex flex-col overflow-hidden focus:outline-none`}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}

interface ModalHeaderProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  titleId?: string;
  onClose?: () => void;
  closeLabel?: string;
}

export function ModalHeader({
  title,
  subtitle,
  icon,
  titleId,
  onClose,
  closeLabel = "بستن پنجره",
}: ModalHeaderProps) {
  return (
    <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-100 shrink-0">
      <div className="flex items-center gap-2.5 min-w-0">
        {icon && <div className="shrink-0">{icon}</div>}
        <div className="min-w-0">
          <h2 id={titleId} className="text-base font-bold text-[#0F172A] truncate">
            {title}
          </h2>
          {subtitle && (
            <p className="text-xs text-slate-500 mt-0.5 truncate">{subtitle}</p>
          )}
        </div>
      </div>

      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label={closeLabel}
          className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function ModalBody({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`px-6 py-5 overflow-y-auto flex-1 ${className}`}>
      {children}
    </div>
  );
}

export function ModalFooter({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`px-6 py-4 border-t border-slate-100 bg-slate-50/50 flex flex-wrap items-center gap-2.5 shrink-0 ${className}`}
    >
      {children}
    </div>
  );
}

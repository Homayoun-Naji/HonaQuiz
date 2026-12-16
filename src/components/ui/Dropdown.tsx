"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

export interface DropdownOption<T extends string = string> {
  value: T;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
}

interface DropdownProps<T extends string = string> {
  options: DropdownOption<T>[];
  value: T;
  onChange: (value: T) => void;
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  id?: string;
  className?: string;
  dir?: "rtl" | "ltr";
  size?: "sm" | "md";
}

interface MenuPosition {
  top: number;
  left: number;
  width: number;
  openUp: boolean;
}

const subscribeNoop = () => () => {};

export function Dropdown<T extends string = string>({
  options,
  value,
  onChange,
  placeholder = "انتخاب کنید...",
  disabled = false,
  ariaLabel,
  id,
  className = "",
  dir = "rtl",
  size = "md",
}: DropdownProps<T>) {
  const generatedId = useId();
  const triggerId = id ?? generatedId;
  const listboxId = `${triggerId}-listbox`;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);

  const [open, setOpen] = useState(false);
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [menuPos, setMenuPos] = useState<MenuPosition>({
    top: 0,
    left: 0,
    width: 200,
    openUp: false,
  });

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const margin = 8;

    const desiredWidth = Math.min(Math.max(rect.width, 160), viewportWidth - margin * 2);
    const clampedLeft = Math.max(
      margin,
      Math.min(rect.left, viewportWidth - desiredWidth - margin)
    );

    const spaceBelow = viewportHeight - rect.bottom - margin;
    const estimatedHeight = Math.min(options.length * 40 + 12, 240);
    const openUp = spaceBelow < estimatedHeight && rect.top - margin > estimatedHeight;

    setMenuPos({
      top: openUp ? rect.top - 6 : rect.bottom + 6,
      left: clampedLeft,
      width: desiredWidth,
      openUp,
    });
  }, [options.length]);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    function handleViewportChange() {
      updatePosition();
    }

    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    }

    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    document.addEventListener("mousedown", handleClickOutside);

    return () => {
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [open, updatePosition]);

  const findNextEnabledIndex = useCallback(
    (startIndex: number, direction: 1 | -1): number => {
      if (options.length === 0) return -1;
      let idx = startIndex;
      for (let step = 0; step < options.length; step++) {
        idx = (idx + direction + options.length) % options.length;
        if (!options[idx]?.disabled) return idx;
      }
      return -1;
    },
    [options]
  );

  function openMenu() {
    if (disabled) return;
    const selectedIdx = options.findIndex(
      (opt) => opt.value === value && !opt.disabled
    );
    const initialIdx =
      selectedIdx >= 0 ? selectedIdx : findNextEnabledIndex(-1, 1);
    setActiveIndex(initialIdx);
    setOpen(true);
  }

  function selectOption(opt: DropdownOption<T>) {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;

    if (!open) {
      if (
        e.key === "Enter" ||
        e.key === " " ||
        e.key === "ArrowDown" ||
        e.key === "ArrowUp"
      ) {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    switch (e.key) {
      case "Escape":
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
        break;
      case "Tab":
        setOpen(false);
        break;
      case "ArrowDown":
        e.preventDefault();
        setActiveIndex((prev) => findNextEnabledIndex(prev, 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActiveIndex((prev) =>
          findNextEnabledIndex(prev < 0 ? 0 : prev, -1)
        );
        break;
      case "Home":
        e.preventDefault();
        setActiveIndex(findNextEnabledIndex(-1, 1));
        break;
      case "End":
        e.preventDefault();
        setActiveIndex(findNextEnabledIndex(0, -1));
        break;
      case "Enter":
      case " ": {
        e.preventDefault();
        const opt = options[activeIndex];
        if (opt && !opt.disabled) {
          selectOption(opt);
        }
        break;
      }
    }
  }

  const paddingClass =
    size === "sm" ? "px-3 py-2 text-xs" : "px-3.5 py-2 text-xs sm:text-sm";

  return (
    <div className={`relative ${className}`}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        disabled={disabled}
        dir={dir}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleKeyDown}
        className={`w-full rounded-xl border bg-white text-[#0F172A] flex items-center justify-between gap-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${paddingClass} ${
          disabled
            ? "bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed"
            : open
              ? "border-[#2563EB] ring-2 ring-[#2563EB]/20"
              : "border-slate-300 hover:border-slate-400"
        }`}
      >
        <span className="flex items-center gap-2 truncate">
          {selectedOption?.icon && (
            <span className="shrink-0 text-slate-500">{selectedOption.icon}</span>
          )}
          <span className={selectedOption ? "truncate" : "text-slate-400 truncate"}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>

        <ChevronDown
          className={`w-4 h-4 shrink-0 text-slate-400 transition-transform duration-150 ${
            open ? "rotate-180 text-[#2563EB]" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open &&
        mounted &&
        createPortal(
          <div
            data-dropdown-portal="true"
            style={{
              position: "fixed",
              top: menuPos.top,
              left: menuPos.left,
              width: menuPos.width,
              transform: menuPos.openUp ? "translateY(-100%)" : undefined,
              zIndex: 70,
            }}
            className="rounded-xl border border-slate-200 bg-white shadow-xl ring-1 ring-slate-900/5 overflow-hidden transition-opacity duration-150"
          >
            <ul
              ref={menuRef}
              id={listboxId}
              role="listbox"
              dir={dir}
              aria-labelledby={triggerId}
              className="max-h-60 overflow-y-auto overscroll-contain p-1.5 space-y-0.5"
            >
              {options.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isActive = idx === activeIndex;
                return (
                  <li
                    key={opt.value}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={opt.disabled || undefined}
                    onMouseEnter={() => {
                      if (!opt.disabled) setActiveIndex(idx);
                    }}
                    onMouseDown={(e) => {
                      // Prevent trigger blur before selection
                      e.preventDefault();
                    }}
                    onClick={() => selectOption(opt)}
                    className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs sm:text-sm transition-colors select-none ${
                      opt.disabled
                        ? "text-slate-300 cursor-not-allowed"
                        : isSelected
                          ? "bg-[#EFF6FF] text-[#1E40AF] font-semibold cursor-pointer"
                          : isActive
                            ? "bg-slate-100 text-[#0F172A] cursor-pointer"
                            : "text-slate-700 hover:bg-slate-50 cursor-pointer"
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      {opt.icon && (
                        <span className="shrink-0">{opt.icon}</span>
                      )}
                      <span className="truncate">{opt.label}</span>
                    </span>
                    {isSelected && (
                      <Check
                        className="w-4 h-4 shrink-0 text-[#2563EB]"
                        aria-hidden="true"
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </div>,
          document.body
        )}
    </div>
  );
}

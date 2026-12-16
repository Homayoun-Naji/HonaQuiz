"use client";

import Image from "next/image";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { ImageOff, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import { lockBodyScroll, unlockBodyScroll } from "@/components/ui/Modal";
import {
  clampPan,
  computeFittedImageSize,
  createGestureState,
  handleGesturePointerDown,
  handleGesturePointerMove,
  handleGesturePointerUp,
  INITIAL_TRANSFORM,
  MAX_ZOOM_SCALE,
  MIN_ZOOM_SCALE,
  WHEEL_ZOOM_SENSITIVITY,
  ZOOM_BUTTON_STEP,
  zoomAroundPoint,
  type Size,
  type ViewerTransform,
} from "@/lib/image-viewer";
import { toPersianNumber } from "@/data/curriculum";
import type { QuestionImage } from "@/types/quiz";

interface QuestionImageViewerProps {
  image: QuestionImage | null;
  onClose: () => void;
}

const KEYBOARD_PAN_STEP_PX = 48;

const subscribeNoop = () => () => {};

export function QuestionImageViewer({
  image,
  onClose,
}: QuestionImageViewerProps) {
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
  const [transform, setTransform] = useState<ViewerTransform>(INITIAL_TRANSFORM);
  const [viewportSize, setViewportSize] = useState<Size>({ width: 0, height: 0 });
  const [naturalDims, setNaturalDims] = useState<Size | null>(null);
  const [isInteracting, setIsInteracting] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  const stageRef = useRef<HTMLDivElement>(null);
  const imageBoxRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const gestureRef = useRef(createGestureState());
  const transformRef = useRef<ViewerTransform>(transform);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    transformRef.current = transform;
  }, [transform]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const pendingTapDecisionRef = useRef<{ shouldClose: boolean } | null>(null);
  const startedInControlsRef = useRef(false);
  const tapFallbackTimerRef = useRef<number | null>(null);

  const clearTapFallbackTimer = useCallback(() => {
    if (tapFallbackTimerRef.current !== null) {
      window.clearTimeout(tapFallbackTimerRef.current);
      tapFallbackTimerRef.current = null;
    }
  }, []);

  // Reset per-image state whenever a new image opens
  useEffect(() => {
    const resetTimer = window.setTimeout(() => {
      setNaturalDims(null);
      setTransform(INITIAL_TRANSFORM);
      setIsInteracting(false);
      setLoadFailed(false);
      setRetryNonce(0);
    }, 0);
    gestureRef.current = createGestureState();
    pendingTapDecisionRef.current = null;
    startedInControlsRef.current = false;
    clearTapFallbackTimer();
    return () => window.clearTimeout(resetTimer);
  }, [image?.src, clearTapFallbackTimer]);

  const effectiveWidth = naturalDims
    ? naturalDims.width
    : image && image.width > 0 && image.height > 0
      ? image.width
      : 800;
  const effectiveHeight = naturalDims
    ? naturalDims.height
    : image && image.width > 0 && image.height > 0
      ? image.height
      : 600;

  const fittedSize = computeFittedImageSize(
    { width: effectiveWidth, height: effectiveHeight },
    viewportSize
  );

  const fittedSizeRef = useRef(fittedSize);
  const viewportSizeRef = useRef(viewportSize);

  useEffect(() => {
    fittedSizeRef.current = fittedSize;
    viewportSizeRef.current = viewportSize;
  }, [fittedSize, viewportSize]);

  const isOpen = Boolean(image) && mounted;

  // Measure viewer stage size and clamp pan on viewport resizes / orientation changes
  useLayoutEffect(() => {
    if (!isOpen) return;

    const updateStageSize = () => {
      const stage = stageRef.current;
      const nextViewport: Size = stage
        ? {
            width: stage.clientWidth || window.innerWidth,
            height: stage.clientHeight || window.innerHeight,
          }
        : {
            width: window.innerWidth,
            height: window.innerHeight,
          };

      setViewportSize(nextViewport);
      setTransform((prev) => {
        if (prev.scale <= MIN_ZOOM_SCALE) return INITIAL_TRANSFORM;
        const nextFitted = computeFittedImageSize(
          { width: effectiveWidth, height: effectiveHeight },
          nextViewport
        );
        const clamped = clampPan(
          prev.pan,
          nextFitted,
          nextViewport,
          prev.scale
        );
        if (clamped.x === prev.pan.x && clamped.y === prev.pan.y) return prev;
        return { scale: prev.scale, pan: clamped };
      });
    };

    updateStageSize();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && stageRef.current) {
      resizeObserver = new ResizeObserver(updateStageSize);
      resizeObserver.observe(stageRef.current);
    }
    window.addEventListener("resize", updateStageSize);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", updateStageSize);
    };
  }, [isOpen, effectiveWidth, effectiveHeight]);

  const handleZoomBy = useCallback((deltaScale: number) => {
    setIsInteracting(false);
    setTransform((prev) =>
      zoomAroundPoint({
        current: prev,
        nextScale: prev.scale + deltaScale,
        focalPointFromCenter: { x: 0, y: 0 },
        fittedSize: fittedSizeRef.current,
        viewportSize: viewportSizeRef.current,
      })
    );
  }, []);

  const handleResetZoom = useCallback(() => {
    setIsInteracting(false);
    setTransform(INITIAL_TRANSFORM);
  }, []);

  // Lock background scroll, manage focus restoration/trapping, and handle Escape + keyboard shortcuts
  useEffect(() => {
    if (!isOpen) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    lockBodyScroll();

    const raf = window.requestAnimationFrame(() => {
      if (
        closeButtonRef.current &&
        !stageRef.current?.contains(document.activeElement)
      ) {
        closeButtonRef.current.focus({ preventScroll: true });
      }
    });

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key === "Tab" && stageRef.current) {
        const focusables = Array.from(
          stageRef.current.querySelectorAll<HTMLElement>(
            "button:not([disabled]), [tabindex]:not([tabindex='-1'])"
          )
        );
        if (focusables.length > 0) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          const active = document.activeElement as HTMLElement | null;

          if (e.shiftKey && (active === first || !stageRef.current.contains(active))) {
            e.preventDefault();
            last.focus();
            return;
          }
          if (!e.shiftKey && (active === last || !stageRef.current.contains(active))) {
            e.preventDefault();
            first.focus();
            return;
          }
        }
      }

      if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        handleZoomBy(ZOOM_BUTTON_STEP);
        return;
      }

      if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        handleZoomBy(-ZOOM_BUTTON_STEP);
        return;
      }

      if (e.key === "0") {
        e.preventDefault();
        handleResetZoom();
        return;
      }

      if (
        transformRef.current.scale > MIN_ZOOM_SCALE &&
        (e.key === "ArrowLeft" ||
          e.key === "ArrowRight" ||
          e.key === "ArrowUp" ||
          e.key === "ArrowDown")
      ) {
        e.preventDefault();
        const delta = {
          x:
            e.key === "ArrowLeft"
              ? KEYBOARD_PAN_STEP_PX
              : e.key === "ArrowRight"
                ? -KEYBOARD_PAN_STEP_PX
                : 0,
          y:
            e.key === "ArrowUp"
              ? KEYBOARD_PAN_STEP_PX
              : e.key === "ArrowDown"
                ? -KEYBOARD_PAN_STEP_PX
                : 0,
        };
        setTransform((prev) => ({
          scale: prev.scale,
          pan: clampPan(
            { x: prev.pan.x + delta.x, y: prev.pan.y + delta.y },
            fittedSizeRef.current,
            viewportSizeRef.current,
            prev.scale
          ),
        }));
      }
    }

    document.addEventListener("keydown", handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(raf);
      clearTapFallbackTimer();
      document.removeEventListener("keydown", handleKeyDown, true);
      unlockBodyScroll();
      if (previouslyFocused && typeof previouslyFocused.focus === "function") {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [isOpen, handleZoomBy, handleResetZoom, clearTapFallbackTimer]);

  // Attach non-passive wheel and Safari gesture listeners for crisp cursor-focal zoom
  useEffect(() => {
    if (!isOpen) return;
    const stage = stageRef.current;
    if (!stage) return;

    function handleWheel(e: WheelEvent) {
      e.preventDefault();
      e.stopPropagation();

      const rect = stage!.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const focalPointFromCenter = {
        x: e.clientX - centerX,
        y: e.clientY - centerY,
      };

      const pixelDeltaY = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const zoomFactor = Math.exp(-pixelDeltaY * WHEEL_ZOOM_SENSITIVITY);

      setIsInteracting(false);
      setTransform((prev) =>
        zoomAroundPoint({
          current: prev,
          nextScale: prev.scale * zoomFactor,
          focalPointFromCenter,
          fittedSize: fittedSizeRef.current,
          viewportSize: viewportSizeRef.current,
        })
      );
    }

    function preventSafariGesture(e: Event) {
      e.preventDefault();
    }

    stage.addEventListener("wheel", handleWheel, { passive: false });
    stage.addEventListener("gesturestart", preventSafariGesture, {
      passive: false,
    });
    stage.addEventListener("gesturechange", preventSafariGesture, {
      passive: false,
    });

    return () => {
      stage.removeEventListener("wheel", handleWheel);
      stage.removeEventListener("gesturestart", preventSafariGesture);
      stage.removeEventListener("gesturechange", preventSafariGesture);
    };
  }, [isOpen]);

  function getStageCenter() {
    const stage = stageRef.current;
    if (!stage) {
      return {
        x: viewportSizeRef.current.width / 2,
        y: viewportSizeRef.current.height / 2,
      };
    }
    const rect = stage.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  }

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;

    const target = e.target as Element | null;
    const isControlTarget = Boolean(
      target?.closest?.('[data-viewer-controls="true"]')
    );
    if (isControlTarget) return;

    clearTapFallbackTimer();
    pendingTapDecisionRef.current = null;

    const isImageTarget = Boolean(
      imageBoxRef.current && target && imageBoxRef.current.contains(target)
    );

    if (e.pointerType === "mouse") {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore in synthetic environments without pointer capture
      }
    }

    setIsInteracting(true);
    handleGesturePointerDown(gestureRef.current, {
      id: e.pointerId,
      pointerType: e.pointerType || "mouse",
      x: e.clientX,
      y: e.clientY,
      isControlTarget,
      isImageTarget,
      currentTransform: transformRef.current,
      viewportCenter: getStageCenter(),
    });
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!gestureRef.current.pointers.has(e.pointerId)) return;

    const next = handleGesturePointerMove(gestureRef.current, {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      currentTransform: transformRef.current,
      fittedSize: fittedSizeRef.current,
      viewportSize: viewportSizeRef.current,
      viewportCenter: getStageCenter(),
    });

    if (next) {
      setTransform(next);
    }
  }

  function finishPointer(
    e: ReactPointerEvent<HTMLDivElement>,
    isCancel: boolean
  ) {
    if (!gestureRef.current.pointers.has(e.pointerId)) return;

    if (e.pointerType === "mouse") {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore in synthetic environments
      }
    }

    const result = handleGesturePointerUp(gestureRef.current, {
      id: e.pointerId,
      isCancel,
      currentTransform: transformRef.current,
    });

    if (gestureRef.current.pointers.size === 0) {
      setIsInteracting(false);
    }

    if (!result.gestureFinished) return;

    pendingTapDecisionRef.current = { shouldClose: result.shouldCloseOnTap };

    const isTouchLike = e.pointerType === "touch" || e.pointerType === "pen";
    if (isTouchLike && result.shouldCloseOnTap) {
      // Fallback if a touch environment does not dispatch a trailing click event
      clearTapFallbackTimer();
      tapFallbackTimerRef.current = window.setTimeout(() => {
        if (pendingTapDecisionRef.current?.shouldClose) {
          pendingTapDecisionRef.current = null;
          onCloseRef.current();
        }
      }, 60);
    }
  }

  if (!isOpen || !image) return null;

  const isZoomed = transform.scale > MIN_ZOOM_SCALE;
  const zoomPercent = Math.round(transform.scale * 100);
  const canZoomIn = transform.scale < MAX_ZOOM_SCALE - 0.001;
  const canZoomOut = transform.scale > MIN_ZOOM_SCALE + 0.001;
  const isAtDefault =
    !canZoomOut && transform.pan.x === 0 && transform.pan.y === 0;

  return createPortal(
    <div
      ref={stageRef}
      role="dialog"
      aria-modal="true"
      aria-label={`نمایش تمام‌صفحه تصویر: ${image.alt}`}
      dir="rtl"
      data-image-viewer-open="true"
      onPointerDownCapture={(e) => {
        const target = e.target as Element | null;
        startedInControlsRef.current = Boolean(
          target?.closest?.('[data-viewer-controls="true"]')
        );
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
      onClick={(e) => {
        e.stopPropagation();
        clearTapFallbackTimer();

        const wasControlGesture = startedInControlsRef.current;
        startedInControlsRef.current = false;

        const target = e.target as Element | null;
        if (
          wasControlGesture ||
          target?.closest?.('[data-viewer-controls="true"]')
        ) {
          pendingTapDecisionRef.current = null;
          return;
        }

        if (pendingTapDecisionRef.current) {
          const { shouldClose } = pendingTapDecisionRef.current;
          pendingTapDecisionRef.current = null;
          if (shouldClose) {
            onCloseRef.current();
          }
          return;
        }

        // Keyboard / synthetic backdrop click fallback
        if (e.target === stageRef.current) {
          onCloseRef.current();
        }
      }}
      style={{
        touchAction: "none",
        overscrollBehavior: "none",
        WebkitUserSelect: "none",
        WebkitTouchCallout: "none",
      }}
      className={`fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/95 backdrop-blur-sm select-none overflow-hidden ${
        isZoomed
          ? isInteracting
            ? "cursor-grabbing"
            : "cursor-grab"
          : "cursor-default"
      }`}
    >
      {/* Top Bar */}
      <div
        data-viewer-controls="true"
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="absolute top-0 inset-x-0 z-20 flex items-center justify-between gap-3 px-3 sm:px-5 py-3 bg-gradient-to-b from-slate-950/80 to-transparent pointer-events-auto"
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            ref={closeButtonRef}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCloseRef.current();
            }}
            aria-label="بستن نمایش تمام‌صفحه"
            title="بستن (Esc)"
            className="w-10 h-10 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-white/15 text-white flex items-center justify-center transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
          <p className="text-xs sm:text-sm text-slate-200/95 font-medium truncate">
            {image.alt}
          </p>
        </div>

        <span className="hidden sm:inline-flex items-center rounded-lg bg-slate-900/70 border border-white/10 px-2.5 py-1 text-[11px] text-slate-300 shrink-0">
          برای بستن Esc را بزنید
        </span>
      </div>

      {/* Fitted & Transformable Image Container */}
      <div
        ref={imageBoxRef}
        data-viewer-image-container="true"
        style={{
          width: fittedSize.width > 0 ? `${fittedSize.width}px` : undefined,
          height: fittedSize.height > 0 ? `${fittedSize.height}px` : undefined,
          transform: `translate3d(${transform.pan.x}px, ${transform.pan.y}px, 0) scale(${transform.scale})`,
          transformOrigin: "center center",
          transition: isInteracting ? "none" : "transform 160ms ease-out",
          willChange: "transform",
        }}
        className={`relative flex items-center justify-center bg-white rounded-lg shadow-2xl pointer-events-auto ${
          fittedSize.width === 0 ? "max-w-[calc(100vw-2rem)] max-h-[calc(100vh-7rem)]" : ""
        }`}
      >
        {loadFailed ? (
          <div className="p-8 text-center space-y-3">
            <ImageOff className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-700">
              بارگذاری تصویر در نمای بزرگ ناموفق بود.
            </p>
            <button
              type="button"
              onClick={() => {
                setLoadFailed(false);
                setRetryNonce((prev) => prev + 1);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              تلاش مجدد
            </button>
          </div>
        ) : (
          <Image
            key={`${image.src}-${retryNonce}`}
            src={
              retryNonce > 0
                ? `${image.src}${image.src.includes("?") ? "&" : "?"}retry=${retryNonce}`
                : image.src
            }
            alt={image.alt}
            width={effectiveWidth}
            height={effectiveHeight}
            unoptimized
            priority
            draggable={false}
            onLoad={(e) => {
              const target = e.currentTarget;
              if (target.naturalWidth > 0 && target.naturalHeight > 0) {
                setNaturalDims((prev) => {
                  if (
                    prev &&
                    prev.width === target.naturalWidth &&
                    prev.height === target.naturalHeight
                  ) {
                    return prev;
                  }
                  return {
                    width: target.naturalWidth,
                    height: target.naturalHeight,
                  };
                });
              }
            }}
            onError={() => {
              setLoadFailed(true);
            }}
            className="block w-full h-full object-contain rounded-lg select-none pointer-events-none"
          />
        )}
      </div>

      {/* Bottom Zoom Controls */}
      <div
        data-viewer-controls="true"
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="absolute bottom-3 sm:bottom-5 inset-x-0 z-20 flex justify-center px-3 pointer-events-none"
      >
        <div className="pointer-events-auto inline-flex items-center gap-1 rounded-2xl bg-slate-900/85 border border-white/15 px-2 py-1.5 text-white shadow-xl backdrop-blur-md">
          <button
            type="button"
            disabled={!canZoomIn}
            onClick={(e) => {
              e.stopPropagation();
              handleZoomBy(ZOOM_BUTTON_STEP);
            }}
            aria-label="بزرگ‌نمایی"
            title="بزرگ‌نمایی (+)"
            className="w-10 h-10 rounded-xl hover:bg-white/10 disabled:opacity-35 disabled:hover:bg-transparent flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8]"
          >
            <ZoomIn className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
          </button>

          <span
            aria-live="polite"
            aria-label={`بزرگ‌نمایی ${toPersianNumber(zoomPercent)} درصد`}
            className="min-w-[3.25rem] text-center text-xs sm:text-sm font-semibold tabular-nums text-slate-100 select-none"
          >
            {toPersianNumber(zoomPercent)}٪
          </span>

          <button
            type="button"
            disabled={!canZoomOut}
            onClick={(e) => {
              e.stopPropagation();
              handleZoomBy(-ZOOM_BUTTON_STEP);
            }}
            aria-label="کوچک‌نمایی"
            title="کوچک‌نمایی (-)"
            className="w-10 h-10 rounded-xl hover:bg-white/10 disabled:opacity-35 disabled:hover:bg-transparent flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8]"
          >
            <ZoomOut className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
          </button>

          <div className="w-px h-5 bg-white/15 mx-0.5" aria-hidden="true" />

          <button
            type="button"
            disabled={isAtDefault}
            onClick={(e) => {
              e.stopPropagation();
              handleResetZoom();
            }}
            aria-label="بازگشت به اندازه پیش‌فرض"
            title="اندازه پیش‌فرض (0)"
            className="h-10 px-2.5 sm:px-3 rounded-xl hover:bg-white/10 disabled:opacity-35 disabled:hover:bg-transparent inline-flex items-center gap-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8]"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">تطبیق با صفحه</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

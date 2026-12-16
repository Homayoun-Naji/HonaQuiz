"use client";

import Image from "next/image";
import { useState } from "react";
import { ImageOff, Maximize2, RotateCcw } from "lucide-react";
import { QuestionImageViewer } from "@/components/QuestionImageViewer";
import type { QuestionImage, QuestionImagePlacement } from "@/types/quiz";

interface QuestionImageGalleryProps {
  questionId: string;
  images?: QuestionImage[];
  placement: QuestionImagePlacement;
  borderClassName?: string;
}

interface DynamicQuestionImageProps {
  image: QuestionImage;
  sizes: string;
  borderClassName: string;
  onOpen: (image: QuestionImage) => void;
}

function DynamicQuestionImage({
  image,
  sizes,
  borderClassName,
  onOpen,
}: DynamicQuestionImageProps) {
  const [measuredDims, setMeasuredDims] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [failed, setFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  const hasMetadataDims = image.width > 0 && image.height > 0;
  const effectiveWidth = hasMetadataDims
    ? image.width
    : (measuredDims?.width ?? 800);
  const effectiveHeight = hasMetadataDims
    ? image.height
    : (measuredDims?.height ?? 600);
  const aspectRatio =
    effectiveWidth > 0 && effectiveHeight > 0
      ? `${effectiveWidth} / ${effectiveHeight}`
      : undefined;

  const imageSrc =
    retryNonce > 0
      ? `${image.src}${image.src.includes("?") ? "&" : "?"}retry=${retryNonce}`
      : image.src;

  if (failed) {
    return (
      <figure
        className={`rounded-xl border ${borderClassName} bg-slate-50 p-4 flex flex-col items-center justify-center gap-2 text-center`}
      >
        <ImageOff className="w-6 h-6 text-slate-400" aria-hidden="true" />
        <p className="text-xs font-medium text-slate-700">
          بارگذاری تصویر این سؤال در حال حاضر ناموفق بود.
        </p>
        {image.alt && (
          <p className="text-[11px] text-slate-500 max-w-md">{image.alt}</p>
        )}
        <button
          type="button"
          onClick={() => {
            setFailed(false);
            setRetryNonce((prev) => prev + 1);
          }}
          className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          تلاش مجدد
        </button>
      </figure>
    );
  }

  return (
    <figure
      className={`rounded-xl border ${borderClassName} bg-white p-2.5 sm:p-3 flex justify-center`}
    >
      <button
        type="button"
        onClick={() => onOpen(image)}
        aria-label={`نمایش تمام‌صفحه تصویر: ${image.alt}`}
        title="کلیک کنید تا تصویر در اندازه تمام‌صفحه باز شود"
        className="group w-full flex flex-col items-center cursor-zoom-in rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
      >
        <div
          className="w-full flex justify-center"
          style={
            hasMetadataDims || measuredDims
              ? { maxWidth: `${effectiveWidth}px` }
              : undefined
          }
        >
          <Image
            key={`${image.src}-${retryNonce}`}
            src={imageSrc}
            alt={image.alt}
            width={effectiveWidth}
            height={effectiveHeight}
            sizes={sizes}
            unoptimized={image.src.startsWith("/api/") || retryNonce > 0}
            style={aspectRatio ? { aspectRatio } : undefined}
            onLoad={(e) => {
              if (hasMetadataDims) return;
              const target = e.currentTarget;
              if (target.naturalWidth > 0 && target.naturalHeight > 0) {
                setMeasuredDims({
                  width: target.naturalWidth,
                  height: target.naturalHeight,
                });
              }
            }}
            onError={() => {
              setFailed(true);
            }}
            className="block w-full h-auto object-contain rounded-lg"
          />
        </div>
        <span
          aria-hidden="true"
          className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 group-hover:text-[#2563EB] transition-colors"
        >
          <Maximize2 className="w-3 h-3" />
          <span>بزرگ‌نمایی تصویر</span>
        </span>
      </button>
    </figure>
  );
}

/**
 * Renders question or explanation images in aspect-ratio-preserving containers
 * without fixed-height clipping, supporting single or multiple images and
 * fullscreen zoomable viewing on click or tap.
 */
export function QuestionImageGallery({
  questionId,
  images,
  placement,
  borderClassName = "border-slate-200",
}: QuestionImageGalleryProps) {
  const [activeImageState, setActiveImageState] = useState<{
    questionId: string;
    image: QuestionImage;
  } | null>(null);
  const activeImage =
    activeImageState?.questionId === questionId ? activeImageState.image : null;
  const setActiveImage = (img: QuestionImage | null) => {
    setActiveImageState(img ? { questionId, image: img } : null);
  };

  if (!images || images.length === 0) return null;

  const filtered = images.filter((img) =>
    placement === "explanation"
      ? img.placement === "explanation"
      : img.placement !== "explanation"
  );

  if (filtered.length === 0) return null;

  const sizes =
    placement === "explanation"
      ? "(max-width: 768px) 100vw, 640px"
      : "(max-width: 768px) 100vw, 680px";

  return (
    <>
      <div className="space-y-3">
        {filtered.map((img, idx) => (
          <DynamicQuestionImage
            key={`${questionId}-${placement}-img-${idx}-${img.src}`}
            image={img}
            sizes={sizes}
            borderClassName={borderClassName}
            onOpen={setActiveImage}
          />
        ))}
      </div>

      <QuestionImageViewer
        image={activeImage}
        onClose={() => setActiveImage(null)}
      />
    </>
  );
}

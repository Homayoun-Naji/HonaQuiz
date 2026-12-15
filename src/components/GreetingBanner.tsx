"use client";

import { useEffect, useState } from "react";
import { getStoredFirstName } from "@/lib/storage";

export function GreetingBanner() {
  const [firstName, setFirstName] = useState<string | null>(null);

  useEffect(() => {
    setFirstName(getStoredFirstName());
    function handleUpdate(e: Event) {
      const custom = e as CustomEvent<string>;
      setFirstName(custom.detail || getStoredFirstName());
    }
    window.addEventListener("honaquiz-name-updated", handleUpdate);
    return () => window.removeEventListener("honaquiz-name-updated", handleUpdate);
  }, []);

  return (
    <div className="space-y-3">
      <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/15 text-white text-xs sm:text-sm font-medium backdrop-blur-sm border border-white/20">
        <span>✨</span>
        <span>
          {firstName
            ? `سلام ${firstName}! آماده‌ای امروز چند تست چالشی بزنیم؟`
            : "سلام! آماده‌ای امروز چند تست چالشی بزنیم؟"}
        </span>
      </div>
    </div>
  );
}

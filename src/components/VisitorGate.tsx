"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LogIn } from "lucide-react";
import { Modal, ModalBody } from "@/components/ui/Modal";
import { useStudentAccount } from "@/components/StudentAuthProvider";
import {
  getOrCreateVisitorToken,
  getStoredFirstName,
  setStoredFirstName,
} from "@/lib/storage";

const SESSION_TRACKED_KEY = "honaquiz_session_visit_tracked";

export function VisitorGate() {
  const pathname = usePathname();
  const isAdminRoute = pathname?.startsWith("/admin") ?? false;
  const isProfileRoute = pathname?.startsWith("/profile") ?? false;
  const { status, user, signInWithGoogle } = useStudentAccount();
  const [showPrompt, setShowPrompt] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isAdminRoute) {
      setShowPrompt(false);
      return;
    }

    const token = getOrCreateVisitorToken();
    const existingName = user?.profile?.firstName ?? getStoredFirstName();

    if (status === "loading" || status === "authenticated" || isProfileRoute) {
      setShowPrompt(false);
    } else if (!existingName) {
      setShowPrompt(true);
    }

    try {
      const alreadyTracked = window.sessionStorage.getItem(SESSION_TRACKED_KEY);
      if (!alreadyTracked) {
        window.sessionStorage.setItem(SESSION_TRACKED_KEY, "1");
        void fetch("/api/visit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            visitorToken: token,
            firstName: existingName ?? undefined,
            countVisit: true,
          }),
        });
      }
    } catch {
      // Ignore sessionStorage restrictions
    }
  }, [isAdminRoute, isProfileRoute, status, user?.profile?.firstName]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = nameInput.trim();
    if (!clean || submitting) return;

    setSubmitting(true);
    setStoredFirstName(clean);
    const token = getOrCreateVisitorToken();

    try {
      await fetch("/api/visit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          visitorToken: token,
          firstName: clean,
          countVisit: false,
        }),
      });
    } catch {
      // Non-blocking
    } finally {
      setSubmitting(false);
      setShowPrompt(false);
      window.dispatchEvent(new CustomEvent("honaquiz-name-updated", { detail: clean }));
    }
  }

  return (
    <Modal
      open={!isAdminRoute && showPrompt}
      onClose={() => {}}
      closeOnOverlayClick={false}
      closeOnEscape={false}
      size="md"
      ariaLabelledBy="welcome-dialog-title"
    >
      <ModalBody className="p-6 sm:p-7">
        <Image
          src="/logo.png"
          alt="لوگوی هُنا کوئیز"
          width={48}
          height={48}
          className="w-12 h-12 rounded-2xl object-contain mb-4 shadow-sm"
        />
        <h2
          id="welcome-dialog-title"
          className="text-xl font-bold text-[#0F172A] mb-2"
        >
          سلام! به هُنا کوئیز خوش آمدی
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed mb-5">
          برای اینکه تجربه تمرین تست‌ها برات صمیمی‌تر و شخصی‌سازی‌شده باشه، فقط اسم کوچکت رو بنویس. هیچ ثبت‌نام یا ایمیلی لازم نیست!
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="student-first-name"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              نام کوچک شما
            </label>
            <input
              id="student-first-name"
              type="text"
              required
              autoFocus
              maxLength={40}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="مثلاً: متین، زهرا، علی..."
              className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB] focus:border-[#2563EB]"
            />
          </div>
          <button
            type="submit"
            disabled={submitting || !nameInput.trim()}
            className="w-full rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] disabled:opacity-50 text-white font-semibold py-2.5 px-4 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2563EB]"
          >
            {submitting ? "در حال ثبت..." : "شروع تمرین"}
          </button>
        </form>

        <div className="mt-4 pt-4 border-t border-slate-100 space-y-2">
          <p className="text-[11px] text-slate-500 text-center">
            یا برای ذخیره ابری و همگام‌سازی نتایج بین دستگاه‌ها وارد شوید:
          </p>
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-[#0F172A] font-medium py-2 px-4 text-xs transition-colors"
          >
            <LogIn className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            <span>ورود با حساب گوگل</span>
          </button>
        </div>
      </ModalBody>
    </Modal>
  );
}

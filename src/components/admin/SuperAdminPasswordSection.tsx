"use client";

import { useState } from "react";
import { signOut } from "next-auth/react";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
} from "lucide-react";
import type { AdminAuthMethod } from "@/lib/auth";
import { AdminDiagnosticAlert } from "@/components/admin/AdminDiagnosticAlert";
import {
  describeClientFetchException,
  fetchWithTimeout,
  parseApiErrorResponse,
  type AdminDiagnosticInfo,
} from "@/lib/client-api";

interface SuperAdminPasswordSectionProps {
  adminEmail: string;
  passwordConfigured: boolean;
  authMethod: AdminAuthMethod;
  isInitialSetupPrompt?: boolean;
  onPasswordConfigured: () => void;
  onSkipToDashboard?: () => void;
  onAuthError?: (message: string) => void;
}

export function SuperAdminPasswordSection({
  adminEmail,
  passwordConfigured,
  authMethod,
  isInitialSetupPrompt = false,
  onPasswordConfigured,
  onSkipToDashboard,
  onAuthError,
}: SuperAdminPasswordSectionProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorDiagnostic, setErrorDiagnostic] = useState<AdminDiagnosticInfo | null>(null);
  const [successText, setSuccessText] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setErrorDiagnostic(null);
    setSuccessText(null);

    if (newPassword !== confirmPassword) {
      setError("رمز عبور جدید و تکرار آن با یکدیگر مطابقت ندارند.");
      return;
    }

    setSubmitting(true);
    try {
      const isSetup = !passwordConfigured;
      const res = await fetchWithTimeout("/api/admin/password", {
        method: isSetup ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isSetup
            ? { newPassword, confirmPassword }
            : { currentPassword, newPassword, confirmPassword }
        ),
        timeoutMs: 15_000,
      });

      if (!res.ok) {
        const parsed = await parseApiErrorResponse(
          res,
          isSetup
            ? "تنظیم رمز عبور ناموفق بود."
            : "تغییر رمز عبور ناموفق بود."
        );
        if (parsed.isAuthError && res.status === 403) {
          onAuthError?.(parsed.message);
        }
        setError(parsed.message);
        setErrorDiagnostic(parsed.diagnostic ?? null);
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        reauthRequired?: boolean;
      } | null;

      if (!data?.ok) {
        setError("پاسخ سرور برای عملیات رمز عبور معتبر نبود.");
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");

      if (isSetup) {
        setSuccessText(
          "رمز عبور مدیر کل با موفقیت ثبت شد. از این پس علاوه بر ورود با گوگل، ورود با ایمیل و رمز عبور نیز فعال است."
        );
        onPasswordConfigured();
        return;
      }

      if (data.reauthRequired) {
        try {
          await signOut({ redirectTo: "/admin?notice=password_changed" });
          return;
        } catch {
          setSuccessText(
            "رمز عبور شما با موفقیت تغییر یافت، اما خروج خودکار نشست فعلی انجام نشد. لطفاً صفحه را بازآوری کرده و با رمز جدید دوباره وارد شوید."
          );
          onPasswordConfigured();
          return;
        }
      }

      setSuccessText(
        "رمز عبور با موفقیت تغییر یافت و تمامی نشست‌های قبلی ورود با رمز عبور باطل شدند."
      );
      onPasswordConfigured();
    } catch (err) {
      setError(
        describeClientFetchException(
          err,
          "خطا در ارتباط با سرور. لطفاً دوباره تلاش کنید."
        ).message
      );
      setErrorDiagnostic(null);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className={
        isInitialSetupPrompt
          ? "max-w-lg mx-auto card-surface p-6 sm:p-8 space-y-5"
          : "card-surface p-5 sm:p-6 space-y-5"
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-bold text-[#0F172A]">
              {passwordConfigured
                ? "تغییر رمز عبور مدیر کل (SUPER_ADMIN)"
                : "تنظیم رمز عبور جایگزین مدیر کل"}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {passwordConfigured ? (
                <>
                  حساب{" "}
                  <span dir="ltr" className="font-mono font-semibold text-[#0F172A]">
                    {adminEmail}
                  </span>{" "}
                  علاوه بر ورود با گوگل، از ورود با ایمیل و رمز عبور نیز پشتیبانی می‌کند.
                </>
              ) : (
                <>
                  هویت حساب{" "}
                  <span dir="ltr" className="font-mono font-semibold text-[#0F172A]">
                    {adminEmail}
                  </span>{" "}
                  از طریق گوگل تایید شده است. با تنظیم رمز عبور، می‌توانید در کنار ورود با گوگل، از طریق ایمیل و رمز عبور نیز وارد پنل مدیریت شوید.
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
              passwordConfigured
                ? "bg-emerald-50 text-[#16A34A] border-emerald-200"
                : "bg-amber-50 text-amber-800 border-amber-200"
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {passwordConfigured ? "رمز عبور فعال است" : "رمز عبور تنظیم نشده"}
            </span>
          </span>

          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200">
            <Lock className="w-3 h-3" aria-hidden="true" />
            <span>
              نشست فعلی:{" "}
              {authMethod === "credentials" ? "ایمیل و رمز عبور" : "گوگل"}
            </span>
          </span>
        </div>
      </div>

      <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 text-xs text-slate-600 space-y-1">
        <p className="font-semibold text-[#0F172A]">الزامات امنیتی رمز عبور:</p>
        <ul className="list-disc list-inside space-y-0.5">
          <li>حداقل ۱۲ کاراکتر (حداکثر ۱۲۸ کاراکتر)</li>
          <li>شامل حروف کوچک و بزرگ انگلیسی و حداقل یک عدد یا علامت</li>
          <li>عدم شباهت با نشانی ایمیل مدیر کل</li>
        </ul>
      </div>

      {error && (
        <AdminDiagnosticAlert
          message={error}
          diagnostic={errorDiagnostic}
          onDismiss={() => {
            setError(null);
            setErrorDiagnostic(null);
          }}
        />
      )}

      {successText && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs sm:text-sm text-emerald-900"
        >
          <CheckCircle2
            className="w-4 h-4 shrink-0 mt-0.5 text-[#16A34A]"
            aria-hidden="true"
          />
          <span>{successText}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {passwordConfigured && (
          <div>
            <label
              htmlFor="admin-current-password"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              رمز عبور فعلی
            </label>
            <div className="relative">
              <input
                id="admin-current-password"
                type={showCurrent ? "text" : "password"}
                required
                autoComplete="current-password"
                dir="ltr"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-sm text-left text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((prev) => !prev)}
                aria-label={showCurrent ? "مخفی کردن رمز فعلی" : "نمایش رمز فعلی"}
                className="absolute inset-y-0 left-2.5 flex items-center text-slate-500 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
              >
                {showCurrent ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        )}

        <div>
          <label
            htmlFor="admin-new-password"
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            رمز عبور جدید
          </label>
          <div className="relative">
            <input
              id="admin-new-password"
              type={showNew ? "text" : "password"}
              required
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
              dir="ltr"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-sm text-left text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
            <button
              type="button"
              onClick={() => setShowNew((prev) => !prev)}
              aria-label={showNew ? "مخفی کردن رمز جدید" : "نمایش رمز جدید"}
              className="absolute inset-y-0 left-2.5 flex items-center text-slate-500 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
            >
              {showNew ? (
                <EyeOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Eye className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="admin-confirm-password"
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            تکرار رمز عبور جدید
          </label>
          <div className="relative">
            <input
              id="admin-confirm-password"
              type={showConfirm ? "text" : "password"}
              required
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
              dir="ltr"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-sm text-left text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
            <button
              type="button"
              onClick={() => setShowConfirm((prev) => !prev)}
              aria-label={showConfirm ? "مخفی کردن تکرار رمز" : "نمایش تکرار رمز"}
              className="absolute inset-y-0 left-2.5 flex items-center text-slate-500 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
            >
              {showConfirm ? (
                <EyeOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Eye className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] disabled:opacity-50 text-white font-semibold px-5 py-2.5 text-xs sm:text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <KeyRound className="w-4 h-4" aria-hidden="true" />
            <span>
              {submitting
                ? "در حال ذخیره..."
                : passwordConfigured
                  ? "تغییر رمز عبور"
                  : "ثبت رمز عبور"}
            </span>
          </button>

          {isInitialSetupPrompt && onSkipToDashboard && (
            <button
              type="button"
              disabled={submitting}
              onClick={onSkipToDashboard}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium px-4 py-2.5 text-xs sm:text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              <span>ورود به داشبورد (تنظیم بعداً)</span>
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

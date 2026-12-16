"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Cloud,
  CloudOff,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { StudentProfile } from "@/types/student";
import { useStudentAccount } from "@/components/StudentAuthProvider";
import {
  StudentGenderIcon,
  getGenderAvatarBadgeClass,
} from "@/components/StudentGenderIcon";
import { StudentProfileForm } from "@/components/StudentProfileForm";
import { getStudentGenderCopy } from "@/lib/student-profile";
import {
  PROGRESS_UPDATED_EVENT,
  getCompletedResultsMap,
} from "@/lib/storage";
import { toPersianNumber } from "@/data/curriculum";

function mapAuthErrorFa(errorCode: string | null): string | null {
  if (!errorCode) return null;
  switch (errorCode) {
    case "OAuthAccountNotLinked":
      return "این ایمیل یا حساب گوگل با نشست دیگری تداخل دارد یا قبلاً با شناسه دیگری ثبت شده است. لطفاً ابتدا خارج شوید و دوباره با حساب مورد نظر وارد شوید.";
    case "AccessDenied":
      return "دسترسی ورود تایید نشد یا ایمیل حساب گوگل شما دارای تاییدیه معتبر نیست.";
    case "Configuration":
      return "پیکربندی احراز هویت گوگل روی سرور کامل نیست یا در ثبت حساب خطا رخ داده است.";
    case "OAuthCallbackError":
    case "OAuthSignin":
      return "برقراری ارتباط با سرویس ورود گوگل ناموفق بود. لطفاً دوباره تلاش کنید.";
    case "SessionRequired":
      return "برای دسترسی به این بخش لازم است با حساب گوگل وارد شوید.";
    default:
      return "ورود با حساب گوگل با خطا مواجه شد. لطفاً دوباره تلاش کنید.";
  }
}

export function StudentProfilePageClient() {
  const searchParams = useSearchParams();
  const authErrorMessage = mapAuthErrorFa(searchParams.get("error"));

  const {
    user,
    status,
    syncState,
    lastSyncedAt,
    syncError,
    syncNeedsReauth,
    authActionError,
    clearAuthActionError,
    syncNow,
    signInWithGoogle,
    signOutStudent,
    refreshSession,
  } = useStudentAccount();

  const [completedCount, setCompletedCount] = useState(0);
  const [practiceCount, setPracticeCount] = useState(0);
  const [examCount, setExamCount] = useState(0);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    function loadStats() {
      const map = getCompletedResultsMap();
      const items = Object.values(map);
      setCompletedCount(items.length);
      setPracticeCount(items.filter((i) => i.mode !== "exam").length);
      setExamCount(items.filter((i) => i.mode === "exam").length);
    }

    loadStats();
    window.addEventListener(PROGRESS_UPDATED_EVENT, loadStats);
    return () => window.removeEventListener(PROGRESS_UPDATED_EVENT, loadStats);
  }, [user?.id]);

  async function handleProfileSaved(_profile: StudentProfile) {
    setSavedNotice(true);
    await refreshSession();
    window.setTimeout(() => setSavedNotice(false), 4000);
  }

  if (status === "loading") {
    return (
      <div className="max-w-2xl mx-auto card-surface p-8 text-center text-sm text-slate-500">
        در حال بررسی وضعیت حساب کاربری...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-xl mx-auto space-y-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#2563EB] hover:underline"
        >
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
          بازگشت به صفحه اصلی
        </Link>

        <div className="card-surface p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
              <Cloud className="w-6 h-6" aria-hidden="true" />
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#0F172A]">
              حساب دانش‌آموزی و همگام‌سازی ابری
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              با ورود از طریق حساب گوگل، نتایج آزمون‌ها، پیشرفت بسته‌ها و تاریخچه مرور حالت تمرین شما در همه دستگاه‌ها همگام‌سازی می‌شود.
            </p>
          </div>

          {(authErrorMessage || authActionError) && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-[#DC2626]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{authActionError || authErrorMessage}</span>
            </div>
          )}

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-2 text-xs text-slate-600 leading-relaxed">
            <p className="font-semibold text-[#0F172A] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#16A34A]" aria-hidden="true" />
              حریم خصوصی و انتقال پیشرفت قبلی
            </p>
            <ul className="list-disc pr-5 space-y-1">
              <li>پیشرفت فعلی شما در این مرورگر به‌صورت خودکار به حساب گوگل منتقل می‌شود.</li>
              <li>پاسخ‌های سؤال‌به‌سؤال حالت آزمون هرگز در سرور ذخیره یا همگام‌سازی نمی‌شوند.</li>
              <li>اطلاعات غیرضروری مانند شماره موبایل، آدرس یا نام مدرسه دریافت نمی‌شود.</li>
            </ul>
          </div>

          <button
            type="button"
            onClick={() => void signInWithGoogle("/profile")}
            className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold py-3 px-5 text-sm transition-colors shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2563EB]"
          >
            <span>ورود با حساب گوگل</span>
          </button>
        </div>
      </div>
    );
  }

  const genderCopy = getStudentGenderCopy(user.profile?.gender);
  const avatarBadgeClass = getGenderAvatarBadgeClass(user.profile?.gender);

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#2563EB] hover:underline"
        >
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
          بازگشت به صفحه اصلی
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void signInWithGoogle("/profile")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-[#EFF6FF] hover:bg-blue-100 px-3.5 py-2 text-xs sm:text-sm font-medium text-[#1E40AF] transition-colors"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            تغییر حساب گوگل
          </button>
          <button
            type="button"
            onClick={() => void signOutStudent()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 transition-colors"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            خروج از حساب
          </button>
        </div>
      </div>

      {(authErrorMessage || authActionError) && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-[#DC2626]"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{authActionError || authErrorMessage}</span>
          </div>
          {authActionError && (
            <button
              type="button"
              onClick={clearAuthActionError}
              className="shrink-0 text-[11px] font-semibold underline hover:no-underline"
            >
              بستن
            </button>
          )}
        </div>
      )}

      {/* Header Summary Card */}
      <div className="card-surface p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className={`w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 ${avatarBadgeClass}`}
          >
            <StudentGenderIcon gender={user.profile?.gender} className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-extrabold text-[#0F172A] truncate">
              {user.profile
                ? `${user.profile.firstName} ${user.profile.lastName}`
                : user.name || "دانش‌آموز هُنا کوئیز"}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {user.profile ? genderCopy.avatarBadgeLabel : "پروفایل در انتظار تکمیل"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncState === "syncing" || !user.profileCompleted}
            onClick={() => void syncNow()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-[#EFF6FF] hover:bg-blue-100 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-[#1E40AF] transition-colors"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${syncState === "syncing" ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>
              {syncState === "syncing" ? "در حال همگام‌سازی..." : "همگام‌سازی دستی"}
            </span>
          </button>
        </div>
      </div>

      {/* Cloud Sync Status */}
      <div className="card-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
            {syncState === "error" ? (
              <CloudOff className="w-4 h-4 text-[#DC2626]" aria-hidden="true" />
            ) : (
              <Cloud className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            )}
            <span>وضعیت همگام‌سازی ابری</span>
          </h2>
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
              !user.profileCompleted
                ? "bg-amber-50 text-amber-800 border border-amber-200"
                : syncState === "error"
                  ? "bg-red-50 text-[#DC2626] border border-red-200"
                  : syncState === "syncing"
                    ? "bg-amber-50 text-amber-800 border border-amber-200"
                    : "bg-emerald-50 text-[#16A34A] border border-emerald-200"
            }`}
          >
            {!user.profileCompleted
              ? "در انتظار تکمیل پروفایل"
              : syncState === "error"
                ? "نیاز به تلاش مجدد"
                : syncState === "syncing"
                  ? "در حال همگام‌سازی"
                  : "همگام با حساب گوگل"}
          </span>
        </div>

        {syncError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#DC2626] bg-red-50 border border-red-200 rounded-xl p-3"
          >
            <span>{syncError}</span>
            {syncNeedsReauth ? (
              <button
                type="button"
                onClick={() => void signInWithGoogle("/profile")}
                className="shrink-0 rounded-lg bg-[#2563EB] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1E40AF]"
              >
                ورود مجدد با گوگل
              </button>
            ) : (
              user.profileCompleted && (
                <button
                  type="button"
                  disabled={syncState === "syncing"}
                  onClick={() => void syncNow()}
                  className="shrink-0 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-[#DC2626] hover:bg-red-100 disabled:opacity-50"
                >
                  تلاش مجدد
                </button>
              )
            )}
          </div>
        )}

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-xl border border-slate-200 p-3">
            <p className="text-[11px] text-slate-500">بسته‌های تکمیل‌شده</p>
            <p className="text-lg font-bold text-[#0F172A] mt-0.5">
              {toPersianNumber(completedCount)}
            </p>
          </div>
          <div className="rounded-xl border border-blue-200 bg-[#EFF6FF]/60 p-3">
            <p className="text-[11px] text-[#1E40AF]">حالت تمرین</p>
            <p className="text-lg font-bold text-[#1E40AF] mt-0.5">
              {toPersianNumber(practiceCount)}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
            <p className="text-[11px] text-amber-800">حالت آزمون (خلاصه)</p>
            <p className="text-lg font-bold text-amber-800 mt-0.5">
              {toPersianNumber(examCount)}
            </p>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 leading-relaxed">
          نتایج حالت تمرین به همراه پاسخ‌های شما برای مرور در دستگاه‌های دیگر ذخیره می‌شوند. در حالت آزمون، تنها خلاصه نتیجه (بدون پاسخ‌های سؤال‌به‌سؤال) همگام‌سازی می‌شود.
          {lastSyncedAt ? ` آخرین همگام‌سازی: ${new Date(lastSyncedAt).toLocaleTimeString("fa-IR")}` : ""}
        </p>
      </div>

      {/* Minimal Student Profile Form */}
      <div className="card-surface p-5 sm:p-6 space-y-4">
        <div className="border-b border-slate-100 pb-3">
          <h2 className="text-base font-bold text-[#0F172A]">
            {user.profileCompleted ? "اطلاعات پروفایل دانش‌آموز" : "تکمیل پروفایل الزامی"}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            تکمیل نام، نام خانوادگی، جنسیت و حداقل یکی از دو مورد پایه تحصیلی یا سال تولد الزامی است.
          </p>
        </div>

        {savedNotice && (
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-[#16A34A] font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>اطلاعات پروفایل با موفقیت ذخیره شد.</span>
          </div>
        )}

        <StudentProfileForm
          email={user.email}
          googleName={user.name}
          googleGivenName={user.googleGivenName}
          googleFamilyName={user.googleFamilyName}
          initialProfile={user.profile}
          submitLabel={user.profileCompleted ? "به‌روزرسانی پروفایل" : "تکمیل پروفایل"}
          onSaved={handleProfileSaved}
        />
      </div>
    </div>
  );
}

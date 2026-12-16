"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { signIn, signOut } from "next-auth/react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Crown,
  Eye,
  EyeOff,
  Flag,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import { toPersianNumber } from "@/data/curriculum";
import type { AdminPageAuthState } from "@/lib/auth";
import {
  AdminOverview,
  type AdminTabId,
  type OverviewStats,
} from "@/components/admin/AdminOverview";
import { AdminDiagnosticAlert } from "@/components/admin/AdminDiagnosticAlert";
import { AdminReportsTab } from "@/components/admin/AdminReportsTab";
import { AdminQuestionBankTab } from "@/components/admin/AdminQuestionBankTab";
import { AdminUsersTab } from "@/components/admin/AdminUsersTab";
import { AdminAdminsTab } from "@/components/admin/AdminAdminsTab";
import { SuperAdminPasswordSection } from "@/components/admin/SuperAdminPasswordSection";
import {
  describeClientFetchException,
  fetchWithTimeout,
  parseApiErrorResponse,
  type AdminDiagnosticInfo,
} from "@/lib/client-api";

interface AdminDashboardClientProps {
  initialAuthState: AdminPageAuthState;
  authErrorCode?: string | null;
  authNoticeCode?: string | null;
}

function mapAdminAuthErrorFa(code: string | null | undefined): string | null {
  if (!code) return null;
  switch (code) {
    case "AccessDenied":
      return "دسترسی ورود تایید نشد یا ایمیل حساب گوگل شما تایید شده نیست.";
    case "Configuration":
      return "پیکربندی ورود گوگل روی سرور کامل نیست. لطفاً متغیرهای محیطی سرور را بررسی کنید.";
    case "OAuthCallbackError":
    case "OAuthSignin":
      return "ارتباط با سرویس ورود گوگل برقرار نشد. لطفاً دوباره تلاش کنید.";
    case "CredentialsSignin":
      return "نشانی ایمیل یا رمز عبور نامعتبر است، یا امکان ورود با رمز عبور برای این حساب فعال نیست.";
    default:
      return "ورود با خطا مواجه شد. لطفاً دوباره تلاش کنید.";
  }
}

function mapAdminNoticeFa(code: string | null | undefined): string | null {
  if (code === "password_changed") {
    return "رمز عبور مدیر کل با موفقیت تغییر یافت. لطفاً با رمز عبور جدید یا حساب گوگل وارد شوید.";
  }
  return null;
}

export function AdminDashboardClient({
  initialAuthState,
  authErrorCode = null,
  authNoticeCode = null,
}: AdminDashboardClientProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<AdminTabId>("overview");
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(
    initialAuthState.status === "authorized"
  );
  const [statsError, setStatsError] = useState<string | null>(null);
  const [statsDiagnostic, setStatsDiagnostic] = useState<AdminDiagnosticInfo | null>(null);
  const [authRevokedError, setAuthRevokedError] = useState<string | null>(null);
  const [authActionError, setAuthActionError] = useState<string | null>(null);
  const [authActionLoading, setAuthActionLoading] = useState(false);

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [passwordLoginLoading, setPasswordLoginLoading] = useState(false);
  const [passwordLoginError, setPasswordLoginError] = useState<string | null>(null);

  const [passwordConfigured, setPasswordConfigured] = useState(
    initialAuthState.status === "authorized"
      ? Boolean(initialAuthState.superAdminSecurity?.passwordConfigured)
      : false
  );
  const [setupScreenDismissed, setSetupScreenDismissed] = useState(false);
  const [dashboardNotice, setDashboardNotice] = useState<string | null>(null);

  const [focusedQuestion, setFocusedQuestion] = useState<{
    questionId: string;
    packageId?: string;
  } | null>(null);

  const isAuthorized = initialAuthState.status === "authorized";

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    setStatsError(null);
    setStatsDiagnostic(null);
    try {
      const res = await fetchWithTimeout("/api/admin/stats", {
        cache: "no-store",
        timeoutMs: 12_000,
      });
      if (res.status === 401 || res.status === 403) {
        const parsed = await parseApiErrorResponse(
          res,
          "دسترسی مدیریتی شما در سرور معتبر نیست یا لغو شده است."
        );
        setAuthRevokedError(parsed.message);
        return;
      }
      if (!res.ok) {
        const parsed = await parseApiErrorResponse(
          res,
          "بارگذاری آمار داشبورد با خطا مواجه شد."
        );
        setStatsError(parsed.message);
        setStatsDiagnostic(parsed.diagnostic ?? null);
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | (OverviewStats & { ok?: boolean })
        | null;
      if (data?.ok) {
        setAuthRevokedError(null);
        setStatsError(null);
        setStatsDiagnostic(null);
        setStats({
          uniqueVisitors: data.uniqueVisitors,
          totalVisits: data.totalVisits,
          totalUsers: data.totalUsers,
          totalAccounts: data.totalAccounts ?? 0,
          totalQuestions: data.totalQuestions,
          totalReports: data.totalReports,
          newReports: data.newReports,
          reviewedReports: data.reviewedReports,
          resolvedReports: data.resolvedReports,
        });
      } else {
        setStatsError("پاسخ سرور برای آمار داشبورد معتبر نبود. لطفاً دوباره تلاش کنید.");
      }
    } catch (err) {
      setStatsError(
        describeClientFetchException(
          err,
          "خطا در ارتباط با سرور برای دریافت آمار داشبورد."
        ).message
      );
    } finally {
      setStatsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAuthorized) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadStats();
    });
    return () => {
      active = false;
    };
  }, [isAuthorized, loadStats]);

  async function handleGoogleAdminSignIn() {
    setPasswordLoginError(null);
    setAuthActionError(null);
    setAuthActionLoading(true);
    try {
      await signIn("google", { redirectTo: "/admin" });
    } catch {
      setPasswordLoginError(
        "انتقال به صفحه ورود گوگل با خطا مواجه شد. لطفاً اتصال اینترنت را بررسی کرده و دوباره تلاش کنید."
      );
    } finally {
      setAuthActionLoading(false);
    }
  }

  async function handlePasswordAdminSignIn(e: React.FormEvent) {
    e.preventDefault();
    setPasswordLoginError(null);
    setPasswordLoginLoading(true);
    try {
      const res = await signIn("admin-credentials", {
        email: loginEmail,
        password: loginPassword,
        redirect: false,
        redirectTo: "/admin",
      });

      if (res?.error) {
        if (res.code === "rate_limited") {
          setPasswordLoginError(
            "تعداد تلاش‌های ناموفق بیش از حد مجاز بوده است. لطفاً دقایقی دیگر دوباره تلاش کنید یا از ورود با گوگل استفاده نمایید."
          );
        } else {
          setPasswordLoginError(
            "نشانی ایمیل یا رمز عبور نامعتبر است، یا ورود با رمز عبور برای این حساب فعال نیست."
          );
        }
        return;
      }

      if (res?.ok) {
        setLoginPassword("");
        router.replace("/admin");
        router.refresh();
        return;
      }

      setPasswordLoginError(
        "نشانی ایمیل یا رمز عبور نامعتبر است، یا ورود با رمز عبور برای این حساب فعال نیست."
      );
    } catch {
      setPasswordLoginError("خطا در ارتباط با سرور. لطفاً دوباره تلاش کنید.");
    } finally {
      setPasswordLoginLoading(false);
    }
  }

  async function handleLogout() {
    setAuthActionLoading(true);
    setAuthActionError(null);
    try {
      await signOut({ redirectTo: "/admin" });
    } catch {
      setAuthActionError(
        "خروج از حساب کاربری با خطا مواجه شد. لطفاً صفحه را بازآوری کرده و دوباره تلاش کنید."
      );
    } finally {
      setAuthActionLoading(false);
    }
  }

  function handleGoToQuestion(questionId: string, packageId: string) {
    setFocusedQuestion({ questionId, packageId });
    setActiveTab("questions");
  }

  const loginErrorText = passwordLoginError ?? mapAdminAuthErrorFa(authErrorCode);
  const loginNoticeText = mapAdminNoticeFa(authNoticeCode);

  if (initialAuthState.status === "unauthenticated") {
    return (
      <div className="max-w-md mx-auto card-surface p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-3">
          <Image
            src="/logo.png"
            alt="لوگوی هُنا کوئیز"
            width={44}
            height={44}
            className="w-11 h-11 rounded-2xl object-contain shrink-0 shadow-sm"
          />
          <div>
            <h1 className="text-xl font-bold text-[#0F172A]">ورود مدیر سیستم</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              پنل مدیریت هُنا کوئیز — احراز هویت مدیران
            </p>
          </div>
        </div>

        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
          دسترسی به داشبورد مدیریت فقط برای حساب‌های جیمیل تاییدشده‌ای که در پایگاه داده ثبت شده‌اند امکان‌پذیر است.
        </p>

        {loginNoticeText && (
          <div
            role="status"
            className="flex items-start gap-2 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl p-3"
          >
            <CheckCircle2
              className="w-4 h-4 shrink-0 mt-0.5 text-[#16A34A]"
              aria-hidden="true"
            />
            <span>{loginNoticeText}</span>
          </div>
        )}

        {loginErrorText && (
          <div
            role="alert"
            className="flex items-start gap-2 text-xs text-[#DC2626] bg-red-50 border border-red-200 rounded-xl p-3"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{loginErrorText}</span>
          </div>
        )}

        <button
          type="button"
          disabled={authActionLoading || passwordLoginLoading}
          onClick={() => void handleGoogleAdminSignIn()}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] disabled:opacity-50 text-white font-semibold py-3 px-4 text-sm transition-colors shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
        >
          <LogIn className="w-4 h-4" aria-hidden="true" />
          <span>{authActionLoading ? "در حال انتقال به گوگل..." : "ورود با گوگل"}</span>
        </button>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-slate-200" />
          <span className="shrink mx-3 text-[11px] font-medium text-slate-500">
            یا ورود با ایمیل و رمز عبور (ویژه مدیر کل)
          </span>
          <div className="flex-grow border-t border-slate-200" />
        </div>

        <form onSubmit={handlePasswordAdminSignIn} className="space-y-3.5">
          <div>
            <label
              htmlFor="admin-login-email"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              نشانی ایمیل مدیر کل
            </label>
            <input
              id="admin-login-email"
              type="email"
              required
              autoComplete="email"
              dir="ltr"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              placeholder="admin@gmail.com"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-left text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>

          <div>
            <label
              htmlFor="admin-login-password"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              رمز عبور
            </label>
            <div className="relative">
              <input
                id="admin-login-password"
                type={showLoginPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                dir="ltr"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-sm text-left text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
              <button
                type="button"
                onClick={() => setShowLoginPassword((prev) => !prev)}
                aria-label={showLoginPassword ? "مخفی کردن رمز عبور" : "نمایش رمز عبور"}
                className="absolute inset-y-0 left-2.5 flex items-center text-slate-500 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
              >
                {showLoginPassword ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={authActionLoading || passwordLoginLoading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-[#0F172A] font-semibold py-2.5 px-4 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <KeyRound className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            <span>
              {passwordLoginLoading
                ? "در حال بررسی..."
                : "ورود با ایمیل و رمز عبور"}
            </span>
          </button>
        </form>

        <p className="text-[11px] text-slate-500 leading-relaxed">
          ورود با ایمیل و رمز عبور فقط برای مدیر کل (SUPER_ADMIN) پس از اولین ورود موفق با گوگل و تنظیم رمز عبور فعال است. در صورتی که هنوز رمز عبوری تنظیم نکرده‌اید، از گزینه «ورود با گوگل» استفاده کنید.
        </p>
      </div>
    );
  }

  if (initialAuthState.status === "error") {
    return (
      <div className="max-w-lg mx-auto card-surface p-6 sm:p-8 space-y-5 border-red-200">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-red-50 text-[#DC2626] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg sm:text-xl font-bold text-[#0F172A]">
              خطا در بررسی وضعیت ورود مدیر
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {initialAuthState.error}
            </p>
            <p dir="ltr" className="text-[11px] font-mono text-slate-500 pt-1">
              Request ID: {initialAuthState.requestId}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          {initialAuthState.retryable && (
            <button
              type="button"
              onClick={() => router.refresh()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold px-4 py-2.5 text-xs sm:text-sm transition-colors"
            >
              تلاش مجدد
            </button>
          )}
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium px-4 py-2.5 text-xs sm:text-sm transition-colors"
          >
            بازگشت به صفحه اصلی
          </Link>
        </div>
      </div>
    );
  }

  if (initialAuthState.status === "forbidden" || authRevokedError) {
    const forbiddenEmail =
      initialAuthState.status === "forbidden"
        ? initialAuthState.email
        : initialAuthState.admin.email;

    return (
      <div className="max-w-lg mx-auto card-surface p-6 sm:p-8 space-y-5 border-red-200">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-red-50 text-[#DC2626] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg sm:text-xl font-bold text-[#0F172A]">
              عدم دسترسی به پنل مدیریت
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {authRevokedError ? (
                authRevokedError
              ) : (
                <>
                  حساب گوگل{" "}
                  <span dir="ltr" className="font-mono font-semibold text-[#0F172A]">
                    {forbiddenEmail}
                  </span>{" "}
                  به عنوان مدیر سیستم در پایگاه داده مجاز نیست.
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={authActionLoading}
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#DC2626] hover:bg-red-700 disabled:opacity-50 text-white font-semibold px-4 py-2.5 text-xs sm:text-sm transition-colors"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>خروج از این حساب گوگل</span>
          </button>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium px-4 py-2.5 text-xs sm:text-sm transition-colors"
          >
            بازگشت به صفحه اصلی
          </Link>
        </div>
      </div>
    );
  }

  const { admin } = initialAuthState;
  const isSuperAdmin = admin.role === "SUPER_ADMIN";
  const authMethod =
    initialAuthState.superAdminSecurity?.authMethod ?? "google";

  if (isSuperAdmin && !passwordConfigured && !setupScreenDismissed) {
    return (
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold text-[#0F172A]">
              تکمیل تنظیمات امنیتی مدیر کل
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              ورود اولیه با گوگل تایید شد — می‌توانید رمز عبور جایگزین خود را تنظیم کنید.
            </p>
          </div>
          <button
            type="button"
            disabled={authActionLoading}
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 px-4 py-2 text-xs sm:text-sm font-medium text-slate-700"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>خروج</span>
          </button>
        </div>

        <SuperAdminPasswordSection
          adminEmail={admin.email}
          passwordConfigured={false}
          authMethod={authMethod}
          isInitialSetupPrompt
          onPasswordConfigured={() => {
            setPasswordConfigured(true);
            setSetupScreenDismissed(true);
            setDashboardNotice(
              "رمز عبور مدیر کل با موفقیت تنظیم شد. از این پس علاوه بر ورود با گوگل، می‌توانید با ایمیل و رمز عبور نیز وارد شوید."
            );
          }}
          onSkipToDashboard={() => setSetupScreenDismissed(true)}
        />
      </div>
    );
  }

  const tabs: {
    id: AdminTabId;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }[] = [
    { id: "overview", label: "نمای کلی", icon: LayoutDashboard },
    {
      id: "reports",
      label: "گزارش‌ها",
      icon: Flag,
      badge: stats?.newReports && stats.newReports > 0 ? stats.newReports : undefined,
    },
    { id: "questions", label: "بانک سوالات", icon: BookOpen },
    { id: "users", label: "کاربران", icon: Users },
    ...(isSuperAdmin
      ? [
          { id: "admins" as const, label: "مدیران سیستم", icon: ShieldCheck },
          { id: "security" as const, label: "امنیت و رمز عبور", icon: KeyRound },
        ]
      : []),
  ];

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#0F172A]">
              داشبورد مدیریت هُنا کوئیز
            </h1>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                isSuperAdmin
                  ? "bg-amber-50 text-amber-800 border-amber-200"
                  : "bg-[#EFF6FF] text-[#1E40AF] border-blue-200"
              }`}
            >
              {isSuperAdmin && <Crown className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{isSuperAdmin ? "مدیر کل (SUPER_ADMIN)" : "مدیر (ADMIN)"}</span>
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500">
            حساب فعال:{" "}
            <span dir="ltr" className="font-mono text-slate-700">
              {admin.email}
            </span>
          </p>
        </div>

        <button
          type="button"
          disabled={authActionLoading}
          onClick={() => void handleLogout()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 px-4 py-2 text-xs sm:text-sm font-medium text-slate-700"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          <span>خروج</span>
        </button>
      </div>

      {dashboardNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs sm:text-sm text-emerald-900"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A34A]" aria-hidden="true" />
            <span>{dashboardNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setDashboardNotice(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            بستن
          </button>
        </div>
      )}

      {authActionError && (
        <AdminDiagnosticAlert
          message={authActionError}
          onDismiss={() => setAuthActionError(null)}
          compact
        />
      )}

      {isSuperAdmin && !passwordConfigured && activeTab !== "security" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs sm:text-sm text-amber-900">
          <span>
            رمز عبور جایگزین برای مدیر کل هنوز تنظیم نشده است. برای فعال‌سازی ورود با ایمیل و رمز عبور، رمز خود را تنظیم کنید.
          </span>
          <button
            type="button"
            onClick={() => setActiveTab("security")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold px-3 py-1.5 text-xs transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
            <span>تنظیم رمز عبور</span>
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <nav
        aria-label="بخش‌های پنل مدیریت"
        className="card-surface p-2 flex flex-wrap items-center gap-1.5"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
                active
                  ? "bg-[#2563EB] text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 hover:text-[#0F172A]"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                    active
                      ? "bg-white/20 text-white"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {toPersianNumber(tab.badge)}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Active Section */}
      {activeTab === "overview" && (
        <AdminOverview
          stats={stats}
          loading={statsLoading}
          statsError={statsError}
          statsDiagnostic={statsDiagnostic}
          onRetryStats={() => void loadStats()}
          onNavigateTab={setActiveTab}
        />
      )}

      {activeTab === "reports" && (
        <AdminReportsTab
          onGoToQuestion={handleGoToQuestion}
          onStatsChanged={() => void loadStats()}
          onAuthError={(msg) => setAuthRevokedError(msg)}
        />
      )}

      {activeTab === "questions" && (
        <AdminQuestionBankTab
          focusedQuestion={focusedQuestion}
          onClearFocus={() => setFocusedQuestion(null)}
          onStatsChanged={() => void loadStats()}
          onAuthError={(msg) => setAuthRevokedError(msg)}
        />
      )}

      {activeTab === "users" && (
        <AdminUsersTab onAuthError={(msg) => setAuthRevokedError(msg)} />
      )}

      {activeTab === "admins" && isSuperAdmin && (
        <AdminAdminsTab
          currentAdminId={admin.adminId}
          onAuthError={(msg) => setAuthRevokedError(msg)}
        />
      )}

      {activeTab === "security" && isSuperAdmin && (
        <SuperAdminPasswordSection
          adminEmail={admin.email}
          passwordConfigured={passwordConfigured}
          authMethod={authMethod}
          onPasswordConfigured={() => setPasswordConfigured(true)}
          onAuthError={(msg) => setAuthRevokedError(msg)}
        />
      )}
    </div>
  );
}

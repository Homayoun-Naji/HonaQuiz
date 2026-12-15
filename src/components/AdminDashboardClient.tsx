"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Flag,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Users,
} from "lucide-react";
import { toPersianNumber } from "@/data/curriculum";
import {
  AdminOverview,
  type AdminTabId,
  type OverviewStats,
} from "@/components/admin/AdminOverview";
import { AdminReportsTab } from "@/components/admin/AdminReportsTab";
import { AdminQuestionBankTab } from "@/components/admin/AdminQuestionBankTab";
import { AdminUsersTab } from "@/components/admin/AdminUsersTab";

interface AdminDashboardClientProps {
  initialAuthenticated: boolean;
  initialMustChangePassword: boolean;
}

export function AdminDashboardClient({
  initialAuthenticated,
  initialMustChangePassword,
}: AdminDashboardClientProps) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [mustChangePassword, setMustChangePassword] = useState(
    initialMustChangePassword
  );

  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwLoading, setPwLoading] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTabId>("overview");
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);

  const [focusedQuestion, setFocusedQuestion] = useState<{
    questionId: string;
    packageId?: string;
  } | null>(null);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const res = await fetch("/api/admin/stats");
      if (res.ok) {
        const data = (await res.json()) as OverviewStats & { ok?: boolean };
        if (data.ok) {
          setStats({
            uniqueVisitors: data.uniqueVisitors,
            totalVisits: data.totalVisits,
            totalUsers: data.totalUsers,
            totalQuestions: data.totalQuestions,
            totalReports: data.totalReports,
            newReports: data.newReports,
            reviewedReports: data.reviewedReports,
            resolvedReports: data.resolvedReports,
          });
        }
      }
    } finally {
      setStatsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authenticated && !mustChangePassword) {
      void loadStats();
    }
  }, [authenticated, mustChangePassword, loadStats]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, password }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        mustChangePassword?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setLoginError(data.error || "ورود ناموفق بود.");
        return;
      }
      setAuthenticated(true);
      setMustChangePassword(Boolean(data.mustChangePassword));
      setPassword("");
    } catch {
      setLoginError("خطا در ارتباط با سرور.");
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    setPwLoading(true);
    try {
      const res = await fetch("/api/admin/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setPwError(data.error || "خطا در تغییر رمز عبور.");
        return;
      }
      setMustChangePassword(false);
      setCurrentPassword("");
      setNewPassword("");
    } catch {
      setPwError("خطا در ارتباط با سرور.");
    } finally {
      setPwLoading(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/admin/logout", { method: "POST" });
    setAuthenticated(false);
    setMustChangePassword(false);
    setStats(null);
    setPhone("");
    setPassword("");
  }

  function handleGoToQuestion(questionId: string, packageId: string) {
    setFocusedQuestion({ questionId, packageId });
    setActiveTab("questions");
  }

  if (!authenticated) {
    return (
      <div className="max-w-md mx-auto card-surface p-6 sm:p-8 space-y-6">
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
            <p className="text-xs text-slate-500 mt-0.5">پنل مدیریت هُنا کوئیز</p>
          </div>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label htmlFor="admin-phone" className="block text-sm font-medium text-slate-700 mb-1">
              شماره موبایل
            </label>
            <input
              id="admin-phone"
              type="tel"
              required
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-left focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>

          <div>
            <label htmlFor="admin-password" className="block text-sm font-medium text-slate-700 mb-1">
              رمز عبور
            </label>
            <input
              id="admin-password"
              type="password"
              required
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-left focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>

          {loginError && (
            <p className="text-xs text-[#DC2626] bg-red-50 border border-red-200 rounded-xl p-3">
              {loginError}
            </p>
          )}

          <button
            type="submit"
            disabled={loginLoading}
            className="w-full rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] disabled:opacity-50 text-white font-semibold py-2.5 px-4 text-sm transition-colors"
          >
            {loginLoading ? "در حال بررسی..." : "ورود به داشبورد"}
          </button>
        </form>
      </div>
    );
  }

  if (mustChangePassword) {
    return (
      <div className="max-w-md mx-auto card-surface p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <KeyRound className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-[#0F172A]">تغییر اجباری رمز عبور اولیه</h1>
            <p className="text-xs text-slate-600 mt-0.5">
              برای دسترسی به داشبورد، ابتدا باید رمز عبور پیش‌فرض را تغییر دهید.
            </p>
          </div>
        </div>

        <form onSubmit={handleChangePassword} className="space-y-4">
          <div>
            <label htmlFor="cur-pw" className="block text-sm font-medium text-slate-700 mb-1">
              رمز عبور فعلی
            </label>
            <input
              id="cur-pw"
              type="password"
              required
              dir="ltr"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-left focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>

          <div>
            <label htmlFor="new-pw" className="block text-sm font-medium text-slate-700 mb-1">
              رمز عبور جدید (حداقل ۶ کاراکتر)
            </label>
            <input
              id="new-pw"
              type="password"
              required
              minLength={6}
              dir="ltr"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-left focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>

          {pwError && (
            <p className="text-xs text-[#DC2626] bg-red-50 border border-red-200 rounded-xl p-3">
              {pwError}
            </p>
          )}

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={pwLoading}
              className="flex-1 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold py-2.5 px-4 text-sm transition-colors"
            >
              {pwLoading ? "در حال ذخیره..." : "ثبت رمز عبور جدید"}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50"
            >
              خروج
            </button>
          </div>
        </form>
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
  ];

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#0F172A]">
            داشبورد مدیریت هُنا کوئیز
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            مدیریت آمار، گزارش‌های کاربران، بانک سوالات و کاربران
          </p>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2 text-xs sm:text-sm font-medium text-slate-700"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          خروج
        </button>
      </div>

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
          onNavigateTab={setActiveTab}
        />
      )}

      {activeTab === "reports" && (
        <AdminReportsTab
          onGoToQuestion={handleGoToQuestion}
          onStatsChanged={() => void loadStats()}
        />
      )}

      {activeTab === "questions" && (
        <AdminQuestionBankTab
          focusedQuestion={focusedQuestion}
          onClearFocus={() => setFocusedQuestion(null)}
          onStatsChanged={() => void loadStats()}
        />
      )}

      {activeTab === "users" && <AdminUsersTab />}
    </div>
  );
}

"use client";

import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Eye,
  Flag,
  ShieldCheck,
  Users,
} from "lucide-react";
import { toPersianNumber } from "@/data/curriculum";
import { AdminDiagnosticAlert } from "@/components/admin/AdminDiagnosticAlert";
import type { AdminDiagnosticInfo } from "@/lib/client-api";

export interface OverviewStats {
  uniqueVisitors: number;
  totalVisits: number;
  totalUsers: number;
  totalAccounts: number;
  totalQuestions: number;
  totalReports: number;
  newReports: number;
  reviewedReports: number;
  resolvedReports: number;
}

export type AdminTabId = "overview" | "reports" | "questions" | "users" | "admins" | "security";

interface AdminOverviewProps {
  stats: OverviewStats | null;
  loading: boolean;
  statsError?: string | null;
  statsDiagnostic?: AdminDiagnosticInfo | null;
  onRetryStats?: () => void;
  onNavigateTab: (tab: AdminTabId) => void;
}

export function AdminOverview({
  stats,
  loading,
  statsError = null,
  statsDiagnostic = null,
  onRetryStats,
  onNavigateTab,
}: AdminOverviewProps) {
  if (loading && !stats) {
    return (
      <div className="card-surface p-8 text-center text-sm text-slate-500">
        در حال بارگذاری آمار داشبورد...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {statsError && (
        <AdminDiagnosticAlert
          message={statsError}
          diagnostic={statsDiagnostic}
          onRetry={onRetryStats}
          retrying={loading}
        />
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="card-surface p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 font-medium">کل سوالات بانک</p>
            <p className="text-2xl font-extrabold text-[#1E40AF] mt-1.5">
              {stats ? toPersianNumber(stats.totalQuestions) : "—"}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
            <BookOpen className="w-5 h-5" aria-hidden="true" />
          </div>
        </div>

        <div className="card-surface p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 font-medium">حساب‌های کاربری گوگل</p>
            <p className="text-2xl font-extrabold text-[#0F172A] mt-1.5">
              {stats ? toPersianNumber(stats.totalAccounts) : "—"}
            </p>
            {stats && (
              <p className="text-[11px] text-slate-400 mt-0.5">
                نام‌های ثبت‌شده مهمان: {toPersianNumber(stats.totalUsers)}
              </p>
            )}
          </div>
          <div className="w-11 h-11 rounded-2xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
            <Users className="w-5 h-5" aria-hidden="true" />
          </div>
        </div>

        <div className="card-surface p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 font-medium">بازدیدکنندگان یکتا</p>
            <p className="text-2xl font-extrabold text-[#0F172A] mt-1.5">
              {stats ? toPersianNumber(stats.uniqueVisitors) : "—"}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <Eye className="w-5 h-5" aria-hidden="true" />
          </div>
        </div>

        <div className="card-surface p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 font-medium">کل بازدیدهای ثبت‌شده</p>
            <p className="text-2xl font-extrabold text-[#0F172A] mt-1.5">
              {stats ? toPersianNumber(stats.totalVisits) : "—"}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <Eye className="w-5 h-5" aria-hidden="true" />
          </div>
        </div>

        <div className="card-surface p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 font-medium">گزارش‌های جدید (در انتظار)</p>
            <p className="text-2xl font-extrabold text-amber-600 mt-1.5">
              {stats ? toPersianNumber(stats.newReports) : "—"}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
        </div>

        <div className="card-surface p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 font-medium">کل گزارش‌ها / حل‌شده</p>
            <p className="text-2xl font-extrabold text-[#16A34A] mt-1.5">
              {stats
                ? `${toPersianNumber(stats.totalReports)} / ${toPersianNumber(stats.resolvedReports)}`
                : "—"}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-[#16A34A] flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* Quick Access */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab("reports")}
          className="card-surface p-5 text-right hover:border-[#2563EB] transition-colors space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-sm text-[#0F172A]">مدیریت گزارش‌های خطا</span>
            <Flag className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            بررسی گزارش‌های ارسالی کاربران، تغییر وضعیت تیکت‌ها و ارجاع مستقیم به سؤال.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("questions")}
          className="card-surface p-5 text-right hover:border-[#2563EB] transition-colors space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-sm text-[#0F172A]">مدیریت بانک سوالات</span>
            <BookOpen className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            جستجو، فیلتر، افزودن، ویرایش و حذف تست‌ها به تفکیک درس، پایه و بسته.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("users")}
          className="card-surface p-5 text-right hover:border-[#2563EB] transition-colors space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-sm text-[#0F172A]">حساب‌های کاربران</span>
            <ShieldCheck className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            مشاهده اطلاعات هویتی و احراز هویت حساب‌های گوگل و تفکیک کاربران عادی از مدیران.
          </p>
        </button>
      </div>
    </div>
  );
}

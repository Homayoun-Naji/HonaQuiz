"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownAZ,
  CheckCircle2,
  Clock,
  Crown,
  History,
  Mail,
  Search,
  Shield,
  Sparkles,
  User as UserIcon,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { toPersianNumber } from "@/data/curriculum";
import { Dropdown, type DropdownOption } from "@/components/ui/Dropdown";
import { Pagination } from "@/components/ui/Pagination";
import { AdminDiagnosticAlert } from "@/components/admin/AdminDiagnosticAlert";
import {
  describeClientFetchException,
  fetchWithTimeout,
  parseApiErrorResponse,
  type AdminDiagnosticInfo,
} from "@/lib/client-api";
import type {
  AdminAuthenticatedAccountRow,
  AdminVisitorRow,
} from "@/lib/admin-api-handlers";

interface AdminUsersTabProps {
  onAuthError?: (message: string) => void;
}

type UsersViewMode = "accounts" | "visitors";

const ACCOUNT_SORT_OPTIONS: DropdownOption<string>[] = [
  { value: "newest", label: "جدیدترین ثبت‌نام", icon: <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> },
  { value: "last_login", label: "آخرین ورود", icon: <Clock className="w-3.5 h-3.5" aria-hidden="true" /> },
  { value: "oldest", label: "قدیمی‌ترین", icon: <History className="w-3.5 h-3.5" aria-hidden="true" /> },
  { value: "name", label: "بر اساس نام", icon: <ArrowDownAZ className="w-3.5 h-3.5" aria-hidden="true" /> },
];

const VISITOR_SORT_OPTIONS: DropdownOption<string>[] = [
  { value: "newest", label: "جدیدترین", icon: <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> },
  { value: "oldest", label: "قدیمی‌ترین", icon: <History className="w-3.5 h-3.5" aria-hidden="true" /> },
  { value: "activity", label: "آخرین فعالیت", icon: <Clock className="w-3.5 h-3.5" aria-hidden="true" /> },
  { value: "name", label: "بر اساس نام", icon: <ArrowDownAZ className="w-3.5 h-3.5" aria-hidden="true" /> },
];

function formatDateFa(iso: string | null): string {
  if (!iso) return "ثبت نشده";
  try {
    return new Date(iso).toLocaleDateString("fa-IR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function formatProviderLabel(providers: string[]): string {
  if (providers.length === 0) return "ثبت‌نشده";
  return providers
    .map((p) => (p === "google" ? "گوگل (Google)" : p))
    .join("، ");
}

function UserAvatar({ src, alt }: { src: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="w-9 h-9 rounded-full bg-[#EFF6FF] text-[#2563EB] border border-blue-200 flex items-center justify-center shrink-0">
        <UserIcon className="w-4 h-4" aria-hidden="true" />
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0 bg-slate-100"
    />
  );
}

export function AdminUsersTab({ onAuthError }: AdminUsersTabProps) {
  const [view, setView] = useState<UsersViewMode>("accounts");
  const [accounts, setAccounts] = useState<AdminAuthenticatedAccountRow[]>([]);
  const [visitors, setVisitors] = useState<AdminVisitorRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sort, setSort] = useState("newest");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorDiagnostic, setErrorDiagnostic] = useState<AdminDiagnosticInfo | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedSearch) return;
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput, debouncedSearch]);

  const fetchUsers = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    try {
      const params = new URLSearchParams({
        view,
        page: String(page),
        limit: "20",
        sort,
      });
      if (debouncedSearch) params.set("search", debouncedSearch);

      const res = await fetchWithTimeout(`/api/admin/users?${params.toString()}`, {
        signal: controller.signal,
        cache: "no-store",
        timeoutMs: 12_000,
      });

      if (controller.signal.aborted) return;

      if (!res.ok) {
        const parsed = await parseApiErrorResponse(
          res,
          "خطا در بارگذاری فهرست کاربران."
        );
        if (parsed.isAuthError) {
          onAuthError?.(parsed.message);
        }
        setError(parsed.message);
        setErrorDiagnostic(parsed.diagnostic ?? null);
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        accounts?: AdminAuthenticatedAccountRow[];
        users?: AdminVisitorRow[];
        total?: number;
        page?: number;
        totalPages?: number;
      } | null;

      if (controller.signal.aborted) return;

      if (!data?.ok) {
        setError("پاسخ سرور برای فهرست کاربران معتبر نبود.");
        setErrorDiagnostic(null);
        return;
      }

      setError(null);
      setErrorDiagnostic(null);
      if (view === "accounts") {
        setAccounts(data.accounts ?? []);
      } else {
        setVisitors(data.users ?? []);
      }
      setTotal(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
      if (data.page && data.page !== page) {
        setPage(data.page);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(describeClientFetchException(err, "خطا در ارتباط با سرور.").message);
      setErrorDiagnostic(null);
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [debouncedSearch, onAuthError, page, sort, view]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void fetchUsers();
    });
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [fetchUsers]);

  function handleSwitchView(nextView: UsersViewMode) {
    if (nextView === view) return;
    setLoading(true);
    setView(nextView);
    setPage(1);
    setSort("newest");
    setSearchInput("");
    setDebouncedSearch("");
  }

  return (
    <div className="card-surface overflow-hidden">
      <div className="p-5 border-b border-slate-100 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
              <Users className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-bold text-base text-[#0F172A]">
                {view === "accounts"
                  ? "حساب‌های کاربری و احراز هویت"
                  : "نام‌های ثبت‌شده بازدیدکنندگان"}
              </h2>
              <p className="text-xs text-slate-500">
                {view === "accounts"
                  ? `مجموع ${toPersianNumber(total)} حساب احراز هویت‌شده (اطلاعات هویتی حساب بدون نمایش فعالیت آزمون)`
                  : `مجموع ${toPersianNumber(total)} کاربر مهمان ثبت‌شده`}
              </p>
            </div>
          </div>

          <div className="inline-flex rounded-xl bg-slate-100 p-1 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => handleSwitchView("accounts")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                view === "accounts"
                  ? "bg-white text-[#1E40AF] shadow-sm"
                  : "text-slate-600 hover:text-[#0F172A]"
              }`}
            >
              حساب‌های گوگل
            </button>
            <button
              type="button"
              onClick={() => handleSwitchView("visitors")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                view === "visitors"
                  ? "bg-white text-[#1E40AF] shadow-sm"
                  : "text-slate-600 hover:text-[#0F172A]"
              }`}
            >
              بازدیدکنندگان مهمان
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative w-full sm:w-72">
            <Search
              className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={
                view === "accounts"
                  ? "جستجو بر اساس نام، ایمیل یا شناسه..."
                  : "جستجوی نام کاربر..."
              }
              aria-label={
                view === "accounts" ? "جستجوی حساب کاربری" : "جستجوی نام کاربر مهمان"
              }
              className="search-input-custom-clear w-full rounded-xl border border-slate-300 pr-9 pl-9 py-2 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setDebouncedSearch("");
                  setPage(1);
                }}
                aria-label="پاک کردن جستجو"
                className="absolute left-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <Dropdown
            options={view === "accounts" ? ACCOUNT_SORT_OPTIONS : VISITOR_SORT_OPTIONS}
            value={sort}
            onChange={(val) => {
              setLoading(true);
              setSort(val);
              setPage(1);
            }}
            ariaLabel="مرتب‌سازی کاربران"
            className="w-full sm:w-48"
          />
        </div>
      </div>

      {error && (
        <div className="p-4">
          <AdminDiagnosticAlert
            message={error}
            diagnostic={errorDiagnostic}
            onRetry={() => void fetchUsers()}
            retrying={loading}
            onDismiss={() => {
              setError(null);
              setErrorDiagnostic(null);
            }}
          />
        </div>
      )}

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">
          در حال بارگذاری اطلاعات کاربران...
        </div>
      ) : view === "accounts" ? (
        accounts.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {debouncedSearch
              ? "حساب کاربری با این مشخصات یافت نشد."
              : "هنوز حساب کاربری احراز هویت‌شده‌ای ثبت نشده است."}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {accounts.map((acc) => (
              <div
                key={acc.id}
                className="p-4 sm:p-5 hover:bg-slate-50/70 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <UserAvatar
                    src={acc.avatarUrl}
                    alt={acc.fullName || acc.email}
                  />
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-[#0F172A]">
                        {acc.fullName || "نام ثبت‌نشده"}
                      </span>

                      {acc.adminRole === "SUPER_ADMIN" ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                          <Crown className="w-3 h-3" aria-hidden="true" />
                          <span>مدیر کل (SUPER_ADMIN)</span>
                        </span>
                      ) : acc.adminRole === "ADMIN" ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#EFF6FF] text-[#1E40AF] border border-blue-200">
                          <Shield className="w-3 h-3" aria-hidden="true" />
                          <span>مدیر (ADMIN)</span>
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                          کاربر عادی
                        </span>
                      )}

                      {acc.emailVerified ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-[#16A34A] border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          <span>ایمیل تاییدشده</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-[#DC2626] border border-red-200">
                          <XCircle className="w-3 h-3" aria-hidden="true" />
                          <span>تاییدنشده</span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 min-w-0">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                        <span dir="ltr" className="font-mono break-all">
                          {acc.email}
                        </span>
                      </span>

                      <span className="text-slate-500">
                        ارائه‌دهنده ورود:{" "}
                        <strong className="text-slate-700 font-medium">
                          {formatProviderLabel(acc.providers)}
                        </strong>
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-400">
                      شناسه کاربر:{" "}
                      <code
                        dir="ltr"
                        className="bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-mono break-all"
                      >
                        {acc.id}
                      </code>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap lg:flex-col items-start lg:items-end gap-x-4 gap-y-1 text-xs text-slate-500 shrink-0">
                  <span>
                    تاریخ ایجاد حساب:{" "}
                    <strong className="text-slate-700 font-medium">
                      {formatDateFa(acc.createdAt)}
                    </strong>
                  </span>
                  <span>
                    آخرین ورود:{" "}
                    <strong className="text-slate-700 font-medium">
                      {formatDateFa(acc.lastLoginAt)}
                    </strong>
                  </span>
                </div>
              </div>
            ))}
          </div>
        )
      ) : visitors.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500">
          {debouncedSearch
            ? "کاربری با این نام یافت نشد."
            : "هنوز کاربری ثبت نشده است."}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs sm:text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 whitespace-nowrap">
              <tr>
                <th className="px-4 py-3 font-semibold">#</th>
                <th className="px-4 py-3 font-semibold">نام کاربر</th>
                <th className="px-4 py-3 font-semibold">تاریخ اولین بازدید</th>
                <th className="px-4 py-3 font-semibold">تاریخ آخرین فعالیت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visitors.map((u, idx) => (
                <tr key={u.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 text-slate-400 whitespace-nowrap">
                    {toPersianNumber((page - 1) * 20 + idx + 1)}
                  </td>
                  <td className="px-4 py-3 font-semibold text-[#0F172A] whitespace-nowrap">
                    {u.firstName}
                  </td>
                  <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                    {formatDateFa(u.firstVisitAt)}
                  </td>
                  <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                    {u.lastActivityAt ? (
                      formatDateFa(u.lastActivityAt)
                    ) : (
                      <span className="text-slate-400">ثبت نشده</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination
        variant="inline"
        currentPage={page}
        totalPages={totalPages}
        disabled={loading}
        ariaLabel="صفحه‌بندی فهرست کاربران"
        onPageChange={(nextPage) => {
          setLoading(true);
          setPage(nextPage);
        }}
      />
    </div>
  );
}

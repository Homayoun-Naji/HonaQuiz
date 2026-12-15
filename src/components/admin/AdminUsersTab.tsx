"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowDownAZ, ChevronLeft, ChevronRight, Clock, History, Search, Sparkles, Users } from "lucide-react";
import { toPersianNumber } from "@/data/curriculum";
import { Dropdown, type DropdownOption } from "@/components/ui/Dropdown";

const USER_SORT_OPTIONS: DropdownOption<string>[] = [
  { value: "newest", label: "جدیدترین", icon: <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> },
  { value: "oldest", label: "قدیمی‌ترین", icon: <History className="w-3.5 h-3.5" aria-hidden="true" /> },
  { value: "activity", label: "آخرین فعالیت", icon: <Clock className="w-3.5 h-3.5" aria-hidden="true" /> },
  { value: "name", label: "بر اساس نام", icon: <ArrowDownAZ className="w-3.5 h-3.5" aria-hidden="true" /> },
];

interface AdminUserRow {
  id: number;
  firstName: string;
  firstVisitAt: string;
  lastActivityAt: string | null;
}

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

export function AdminUsersTab() {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("newest");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "25",
        sort,
      });
      if (search.trim()) params.set("search", search.trim());

      const res = await fetch(`/api/admin/users?${params.toString()}`);
      const data = (await res.json()) as {
        ok?: boolean;
        users?: AdminUserRow[];
        total?: number;
        totalPages?: number;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        setError(data.error || "خطا در بارگذاری فهرست کاربران.");
        return;
      }

      setUsers(data.users ?? []);
      setTotal(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
    } catch {
      setError("خطا در ارتباط با سرور.");
    } finally {
      setLoading(false);
    }
  }, [page, sort, search]);

  useEffect(() => {
    void fetchUsers();
  }, [fetchUsers]);

  return (
    <div className="card-surface overflow-hidden">
      <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
            <Users className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-bold text-base text-[#0F172A]">کاربران</h2>
            <p className="text-xs text-slate-500">
              مجموع {toPersianNumber(total)} کاربر ثبت‌شده
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full sm:w-auto">
          <div className="relative w-full sm:w-56">
            <Search
              className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="جستجوی نام کاربر..."
              className="w-full rounded-xl border border-slate-300 pr-9 pl-3 py-2 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>

          <Dropdown
            options={USER_SORT_OPTIONS}
            value={sort}
            onChange={(val) => {
              setSort(val);
              setPage(1);
            }}
            ariaLabel="مرتب‌سازی کاربران"
            className="w-full sm:w-44"
          />
        </div>
      </div>

      {error && (
        <div className="p-4 m-4 rounded-xl bg-red-50 border border-red-200 text-xs text-[#DC2626]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">
          در حال بارگذاری اطلاعات کاربران...
        </div>
      ) : users.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500">
          {search.trim() ? "کاربری با این نام یافت نشد." : "هنوز کاربری ثبت نشده است."}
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
              {users.map((u, idx) => (
                <tr key={u.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 text-slate-400 whitespace-nowrap">
                    {toPersianNumber((page - 1) * 25 + idx + 1)}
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

      {totalPages > 1 && (
        <div className="p-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
          <span>
            صفحه {toPersianNumber(page)} از {toPersianNumber(totalPages)}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
              قبلی
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40"
            >
              بعدی
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

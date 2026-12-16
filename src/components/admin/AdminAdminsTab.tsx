"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Crown,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
} from "lucide-react";
import { toPersianNumber } from "@/data/curriculum";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Dropdown, type DropdownOption } from "@/components/ui/Dropdown";
import { AdminDiagnosticAlert } from "@/components/admin/AdminDiagnosticAlert";
import {
  describeClientFetchException,
  fetchWithTimeout,
  parseApiErrorResponse,
  type AdminDiagnosticInfo,
} from "@/lib/client-api";
import type { AdminAccountRecord, AdminRole } from "@/lib/admin-auth-repository";

interface AdminAdminsTabProps {
  currentAdminId: string;
  onAuthError?: (message: string) => void;
}

const ROLE_OPTIONS: DropdownOption<AdminRole>[] = [
  { value: "ADMIN", label: "مدیر (ADMIN)" },
  { value: "SUPER_ADMIN", label: "مدیر کل (SUPER_ADMIN)" },
];

function formatDateFa(iso: string): string {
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

export function AdminAdminsTab({ currentAdminId, onAuthError }: AdminAdminsTabProps) {
  const [admins, setAdmins] = useState<AdminAccountRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorDiagnostic, setErrorDiagnostic] = useState<AdminDiagnosticInfo | null>(null);
  const [notice, setNotice] = useState<{
    type: "success" | "error";
    text: string;
    diagnostic?: AdminDiagnosticInfo | null;
  } | null>(null);

  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<AdminRole>("ADMIN");
  const [creating, setCreating] = useState(false);

  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminAccountRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAdmins = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchWithTimeout("/api/admin/admins", {
        cache: "no-store",
        timeoutMs: 12_000,
      });
      if (!res.ok) {
        const parsed = await parseApiErrorResponse(
          res,
          "خطا در دریافت فهرست مدیران سیستم."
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
        admins?: AdminAccountRecord[];
      } | null;
      if (!data?.ok) {
        setError("پاسخ سرور برای فهرست مدیران معتبر نبود.");
        setErrorDiagnostic(null);
        return;
      }
      setError(null);
      setErrorDiagnostic(null);
      setAdmins(data.admins ?? []);
    } catch (err) {
      setError(describeClientFetchException(err, "خطا در ارتباط با سرور.").message);
      setErrorDiagnostic(null);
    } finally {
      setLoading(false);
    }
  }, [onAuthError]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAdmins();
    });
    return () => {
      active = false;
    };
  }, [loadAdmins]);

  const superAdminCount = admins.filter((a) => a.role === "SUPER_ADMIN").length;

  async function handleAddAdmin(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setCreating(true);
    try {
      const res = await fetchWithTimeout("/api/admin/admins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: newEmail,
          role: newRole,
        }),
        timeoutMs: 12_000,
      });
      if (!res.ok) {
        const parsed = await parseApiErrorResponse(res, "ثبت مدیر جدید ناموفق بود.");
        if (parsed.isAuthError) {
          onAuthError?.(parsed.message);
        }
        setNotice({
          type: "error",
          text: parsed.message,
          diagnostic: parsed.diagnostic ?? null,
        });
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        admin?: AdminAccountRecord;
      } | null;
      if (!data?.ok) {
        setNotice({
          type: "error",
          text: "پاسخ سرور در ثبت مدیر جدید معتبر نبود.",
        });
        return;
      }
      setNewEmail("");
      setNewRole("ADMIN");
      setNotice({
        type: "success",
        text: `مدیر جدید (${data.admin?.email ?? ""}) با موفقیت ثبت شد.`,
      });
      await loadAdmins();
    } catch (err) {
      setNotice({
        type: "error",
        text: describeClientFetchException(err, "خطا در ارتباط با سرور.").message,
      });
    } finally {
      setCreating(false);
    }
  }

  async function handleRoleChange(admin: AdminAccountRecord, nextRole: AdminRole) {
    if (admin.role === nextRole) return;
    setNotice(null);
    setUpdatingId(admin.id);
    try {
      const res = await fetchWithTimeout(
        `/api/admin/admins/${encodeURIComponent(admin.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role: nextRole }),
          timeoutMs: 12_000,
        }
      );
      if (!res.ok) {
        const parsed = await parseApiErrorResponse(
          res,
          "تغییر سطح دسترسی انجام نشد."
        );
        if (parsed.isAuthError) {
          onAuthError?.(parsed.message);
        }
        setNotice({
          type: "error",
          text: parsed.message,
          diagnostic: parsed.diagnostic ?? null,
        });
        return;
      }

      const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
      if (!data?.ok) {
        setNotice({
          type: "error",
          text: "پاسخ سرور در تغییر نقش مدیر معتبر نبود.",
        });
        return;
      }
      setNotice({
        type: "success",
        text: `نقش ${admin.email} با موفقیت به ${nextRole === "SUPER_ADMIN" ? "مدیر کل" : "مدیر"} تغییر یافت.`,
      });
      await loadAdmins();
    } catch (err) {
      setNotice({
        type: "error",
        text: describeClientFetchException(err, "خطا در ارتباط با سرور.").message,
      });
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    const deletedEmail = deleteTarget.email;
    setDeleting(true);
    setNotice(null);
    try {
      const res = await fetchWithTimeout(
        `/api/admin/admins/${encodeURIComponent(deleteTarget.id)}`,
        { method: "DELETE", timeoutMs: 12_000 }
      );
      if (!res.ok) {
        const parsed = await parseApiErrorResponse(res, "حذف مدیر انجام نشد.");
        if (parsed.isAuthError) {
          onAuthError?.(parsed.message);
        }
        setNotice({
          type: "error",
          text: parsed.message,
          diagnostic: parsed.diagnostic ?? null,
        });
        setDeleteTarget(null);
        return;
      }

      const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
      if (!data?.ok) {
        setNotice({
          type: "error",
          text: "پاسخ سرور در حذف مدیر معتبر نبود.",
        });
        setDeleteTarget(null);
        return;
      }
      setNotice({
        type: "success",
        text: `دسترسی مدیریتی ${deletedEmail} بلافاصله لغو شد.`,
      });
      setDeleteTarget(null);
      await loadAdmins();
    } catch (err) {
      setNotice({
        type: "error",
        text: describeClientFetchException(err, "خطا در ارتباط با سرور.").message,
      });
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="card-surface p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-bold text-base text-[#0F172A]">
                مدیریت مدیران سیستم
              </h2>
              <p className="text-xs text-slate-500">
                فقط نشانی‌های جیمیل ثبت‌شده در این بخش می‌توانند با ورود گوگل به پنل مدیریت دسترسی داشته باشند ({toPersianNumber(admins.length)} مدیر فعال).
              </p>
            </div>
          </div>
        </div>

        <form
          onSubmit={handleAddAdmin}
          className="grid grid-cols-1 sm:grid-cols-[1fr_220px_auto] gap-2.5 items-end pt-2 border-t border-slate-100"
        >
          <div>
            <label
              htmlFor="new-admin-email"
              className="block text-xs font-medium text-slate-600 mb-1"
            >
              نشانی جیمیل مدیر جدید (@gmail.com)
            </label>
            <input
              id="new-admin-email"
              type="email"
              required
              dir="ltr"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="admin.name@gmail.com"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm text-left text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>

          <div>
            <label
              htmlFor="new-admin-role"
              className="block text-xs font-medium text-slate-600 mb-1"
            >
              سطح دسترسی
            </label>
            <Dropdown
              id="new-admin-role"
              ariaLabel="سطح دسترسی مدیر جدید"
              options={ROLE_OPTIONS}
              value={newRole}
              onChange={setNewRole}
            />
          </div>

          <button
            type="submit"
            disabled={creating || !newEmail.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] disabled:opacity-50 text-white font-semibold px-4 py-2 text-xs sm:text-sm transition-colors h-[38px]"
          >
            <UserPlus className="w-4 h-4" aria-hidden="true" />
            <span>{creating ? "در حال ثبت..." : "افزودن مدیر"}</span>
          </button>
        </form>

        <p className="text-[11px] sm:text-xs text-slate-500 leading-relaxed bg-slate-50 rounded-xl px-3.5 py-2.5 border border-slate-200/70">
          <strong>رویه ایمن انتقال مالکیت (SUPER_ADMIN):</strong> برای جلوگیری از قفل شدن دسترسی، آخرین مدیر کل قابل حذف یا تنزل درجه نیست. برای انتقال مالکیت، ابتدا ایمیل مدیر کل جدید را با نقش{" "}
          <span dir="ltr" className="font-mono font-semibold">SUPER_ADMIN</span>{" "}
          ثبت کنید و سپس از طریق حساب جدید، مدیر کل قبلی را تغییر نقش یا حذف نمایید.
        </p>
      </div>

      {notice &&
        (notice.type === "success" ? (
          <div
            role="status"
            className="flex items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs sm:text-sm bg-emerald-50 border-emerald-200 text-emerald-900"
          >
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A34A]" aria-hidden="true" />
              <span>{notice.text}</span>
            </span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs font-semibold underline shrink-0"
            >
              بستن
            </button>
          </div>
        ) : (
          <AdminDiagnosticAlert
            message={notice.text}
            diagnostic={notice.diagnostic}
            onDismiss={() => setNotice(null)}
          />
        ))}

      {error && (
        <AdminDiagnosticAlert
          message={error}
          diagnostic={errorDiagnostic}
          onRetry={() => void loadAdmins()}
          retrying={loading}
          onDismiss={() => {
            setError(null);
            setErrorDiagnostic(null);
          }}
        />
      )}

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-slate-500">
          در حال بارگذاری فهرست مدیران...
        </div>
      ) : admins.length === 0 ? (
        <div className="card-surface p-8 text-center text-sm text-slate-500">
          هیچ مدیری در پایگاه داده ثبت نشده است.
        </div>
      ) : (
        <div className="space-y-3">
          {admins.map((admin) => {
            const isSelf = admin.id === currentAdminId;
            const isLastSuper = admin.role === "SUPER_ADMIN" && superAdminCount <= 1;
            const disableRoleChange = updatingId === admin.id || isLastSuper;
            const disableDelete = isSelf || isLastSuper;

            return (
              <div
                key={admin.id}
                className="card-surface p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      dir="ltr"
                      className="font-bold text-sm text-[#0F172A] break-all"
                    >
                      {admin.email}
                    </span>

                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                        admin.role === "SUPER_ADMIN"
                          ? "bg-amber-50 text-amber-800 border-amber-200"
                          : "bg-[#EFF6FF] text-[#1E40AF] border-blue-200"
                      }`}
                    >
                      {admin.role === "SUPER_ADMIN" ? (
                        <Crown className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <Shield className="w-3 h-3" aria-hidden="true" />
                      )}
                      <span>
                        {admin.role === "SUPER_ADMIN"
                          ? "مدیر کل (SUPER_ADMIN)"
                          : "مدیر (ADMIN)"}
                      </span>
                    </span>

                    {isSelf && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-[#16A34A] border border-emerald-200">
                        شما
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-500">
                    تاریخ ثبت: {formatDateFa(admin.createdAt)}
                    {admin.grantedByEmail ? (
                      <>
                        {" · "}ثبت‌شده توسط:{" "}
                        <span dir="ltr" className="font-mono text-slate-600">
                          {admin.grantedByEmail}
                        </span>
                      </>
                    ) : null}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <div className="w-48">
                    <Dropdown
                      ariaLabel={`تغییر نقش ${admin.email}`}
                      disabled={disableRoleChange}
                      options={ROLE_OPTIONS}
                      value={admin.role}
                      onChange={(nextRole) => void handleRoleChange(admin, nextRole)}
                    />
                  </div>

                  <button
                    type="button"
                    disabled={disableDelete}
                    onClick={() => setDeleteTarget(admin)}
                    title={
                      isSelf
                        ? "امکان حذف حساب فعلی خودتان وجود ندارد"
                        : isLastSuper
                          ? "امکان حذف آخرین مدیر کل وجود ندارد"
                          : "حذف دسترسی مدیر"
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-40 disabled:cursor-not-allowed px-3 py-2 text-xs font-semibold text-[#DC2626] transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>حذف</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
        title="لغو دسترسی مدیر سیستم"
        confirmLabel="بله، حذف شود"
        cancelLabel="انصراف"
        loading={deleting}
        destructive
        description={
          deleteTarget ? (
            <>
              آیا از حذف دسترسی مدیریتی{" "}
              <span dir="ltr" className="font-mono font-bold">
                {deleteTarget.email}
              </span>{" "}
              مطمئن هستید؟ با تایید این عملیات، دسترسی او به پنل مدیریت و تمامی مسیرهای اجرایی بلافاصله لغو می‌شود (حساب گوگل عادی او به عنوان کاربر دانش‌آموز دست‌نخورده می‌ماند).
            </>
          ) : null
        }
      />
    </div>
  );
}

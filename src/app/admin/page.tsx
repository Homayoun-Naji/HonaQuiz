import type { Metadata } from "next";
import { getAdminPageAuthState } from "@/lib/auth";
import { AdminDashboardClient } from "@/components/AdminDashboardClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "پنل مدیریت | هُنا کوئیز",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const [authState, resolvedSearch] = await Promise.all([
    getAdminPageAuthState(),
    searchParams,
  ]);

  const clientKey =
    authState.status === "authorized"
      ? `authorized:${authState.admin.adminId}:${authState.superAdminSecurity?.passwordConfigured ? "pw" : "nopw"}`
      : authState.status;

  return (
    <AdminDashboardClient
      key={clientKey}
      initialAuthState={authState}
      authErrorCode={resolvedSearch.error ?? null}
      authNoticeCode={resolvedSearch.notice ?? null}
    />
  );
}

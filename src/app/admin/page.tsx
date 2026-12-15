import { getAdminSession } from "@/lib/auth";
import { AdminDashboardClient } from "@/components/AdminDashboardClient";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await getAdminSession();

  return (
    <AdminDashboardClient
      initialAuthenticated={Boolean(session)}
      initialMustChangePassword={Boolean(session?.mustChangePassword)}
    />
  );
}

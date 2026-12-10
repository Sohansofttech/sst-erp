import AdminDashboard from "@/components/admin/AdminDashboard";
import { redirect } from "next/navigation";
import { verifyAdminPageAccess } from "@/lib/security/admin-page-guard";
import { getRoleLandingRoute } from "@/lib/security/rbac";

// The admin dashboard is rendered only after request-time authentication.
// It cannot provide an unauthenticated instant-navigation shell.
export const instant = false;

export default async function AdminDashboardPage() {
  const auth = await verifyAdminPageAccess();
  if (auth?.role?.toUpperCase() === "HOSTEL_WARDEN") {
    redirect(getRoleLandingRoute(auth.role));
  }

  return <AdminDashboard />;
}

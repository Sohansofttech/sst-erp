import AdminDashboard from "@/components/admin/AdminDashboard";

// The admin dashboard is rendered only after request-time authentication.
// It cannot provide an unauthenticated instant-navigation shell.
export const instant = false;

export default function AdminDashboardPage() {
  return <AdminDashboard />;
}

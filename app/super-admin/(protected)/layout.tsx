import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SuperAdminShell } from "@/components/super-admin/super-admin-shell";
import { LogoutButton } from "@/components/super-admin/logout-button";
import { hasSuperAdminRole } from "@/lib/super-admin/authorization";
import { createClient } from "@/lib/supabase/server";
import { connection } from "next/server";
import { getSession } from "@/lib/auth/session";
import "../super-admin.css";

export const metadata: Metadata = {
  title: "Super Admin | Sohan Soft Tech SST-ERP",
  description: "Platform administration dashboard for SST-ERP.",
};

export const instant = false;

export default async function ProtectedAdminLayout({ children }: { children: React.ReactNode }) {
  await connection();

  // 1. Check ERP session (sst_session cookie)
  const erpSession = await getSession();
  if (erpSession) {
    const isAuthorized = erpSession.role === "SUPER_ADMIN" && await hasSuperAdminRole({
      userId: erpSession.userId,
      email: erpSession.email,
    });
    if (isAuthorized) {
      return (
        <SuperAdminShell userEmail={erpSession.email || "superadmin@sohansofttech.com"}>
          {children}
        </SuperAdminShell>
      );
    }
    return (
      <div className="super-admin sa-access-page">
        <section className="sa-access-card" role="alert">
          <h1>Super Admin access required</h1>
          <p>Your account is signed in as {erpSession.role}, but it does not have an active Super Admin role.</p>
          <LogoutButton className="sa-back-link" />
        </section>
      </div>
    );
  }

  // 2. Fallback to Supabase Auth
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();

  if (error || !user) redirect("/super-admin/login");

  let isSuperAdmin = false;
  try {
    isSuperAdmin = await hasSuperAdminRole(user.id);
  } catch {
    return (
      <div className="super-admin sa-access-page">
        <section className="sa-access-card" role="alert">
          <h1>Access could not be verified</h1>
          <p>The platform could not verify your Super Admin access. Please try again later or contact your platform administrator.</p>
          <LogoutButton className="sa-back-link" />
        </section>
      </div>
    );
  }

  if (!isSuperAdmin) {
    return (
      <div className="super-admin sa-access-page">
        <section className="sa-access-card" role="alert">
          <h1>Super Admin access required</h1>
          <p>Your account is signed in, but it does not have an active Super Admin role.</p>
          <LogoutButton className="sa-back-link" />
        </section>
      </div>
    );
  }

  return <SuperAdminShell userEmail={user.phone ?? user.email ?? "Super Admin"}>{children}</SuperAdminShell>;
}

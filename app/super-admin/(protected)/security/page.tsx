import { connection } from "next/server";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { getSecurityOverview } from "@/lib/security/security-centre.service";
import { getSecurityPasswordPolicy } from "@/lib/security/password-policy";
import { getAdminMfaStatus } from "@/lib/security/totp-mfa";
import { SecurityControlCentre } from "@/components/super-admin/security-control-centre";
import { randomUUID } from "node:crypto";
import { scheduleSuperAdminPageTiming, startSuperAdminTimer } from "@/lib/super-admin/performance";

export default async function SecurityControlCentrePage() {
  await connection();
  scheduleSuperAdminPageTiming(randomUUID(), "security", startSuperAdminTimer());
  const actor = await requireSuperAdmin();

  const [initialOverview, initialPolicy, initialMfa] = await Promise.all([
    getSecurityOverview({ range: "30d" }),
    getSecurityPasswordPolicy(),
    actor.id
      ? getAdminMfaStatus(actor.id)
      : Promise.resolve({
          statusAvailable: false,
          isEnrolled: false,
          enrolledAt: null,
          remainingBackupCodes: 0,
          totalBackupCodes: 0,
        }),
  ]);

  return (
    <SecurityControlCentre
      actorEmail={actor.email ?? "Super Admin"}
      initialOverview={initialOverview}
      initialPolicy={initialPolicy}
      initialMfa={initialMfa}
    />
  );
}

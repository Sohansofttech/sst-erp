"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/super-admin/prisma";
import { AUTH_COOKIE_NAME, SUPPORT_ACCESS_COOKIE_NAME } from "@/lib/auth/jwt";
import { BILLING_SESSION_COOKIE_NAME } from "@/lib/auth/billing-session";
import { TEACHER_AUTH_COOKIE } from "@/lib/auth/teacher-session";

export async function signOut() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) {
    await prisma.platformAuditLog.create({
      data: {
        userId: user.id,
        action: "SUPER_ADMIN_LOGOUT",
        entity: "User",
        entityId: user.id,
        result: "SUCCESS",
        requestId: crypto.randomUUID(),
      },
    }).catch(() => undefined);
  }
  await supabase.auth.signOut({ scope: "local" });

  try {
    const cookieStore = await cookies();
    cookieStore.delete(AUTH_COOKIE_NAME);
    cookieStore.delete("sst_session");
    cookieStore.delete(TEACHER_AUTH_COOKIE);
    cookieStore.delete(SUPPORT_ACCESS_COOKIE_NAME);
    cookieStore.delete(BILLING_SESSION_COOKIE_NAME);
  } catch {
    // Non-cookie context
  }

  redirect("/super-admin/login");
}

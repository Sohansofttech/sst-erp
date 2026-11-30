import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getSession } from "@/lib/auth/session";

export default function TeacherPortalEntry() {
  return (
    <Suspense fallback={<PortalEntryFallback />}>
      <TeacherPortalRedirect />
    </Suspense>
  );
}

async function TeacherPortalRedirect() {
  await connection();
  const session = await getSession();

  if (!session) {
    redirect("/login?role=teacher");
  }

  const role = (session.role || "").toUpperCase();
  if (role === "TEACHER") {
    const institutionRoute = session.institutionSlug || session.institutionId;
    if (!institutionRoute) {
      redirect("/login?role=teacher");
    }
    redirect(`/campus/${encodeURIComponent(institutionRoute)}/teacher`);
  }

  // Ensure only the Teacher Portal login or dashboard opens
  redirect("/login?role=teacher");
  return null;
}

function PortalEntryFallback() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#EEF1F5] text-sm text-[#64748B]">
      Opening Teacher Portal…
    </main>
  );
}

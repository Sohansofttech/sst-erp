import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getSession } from "@/lib/auth/session";

export default function StudentRootPage() {
  return (
    <Suspense fallback={<PortalEntryFallback />}>
      <StudentPortalRedirect />
    </Suspense>
  );
}

async function StudentPortalRedirect() {
  await connection();
  const session = await getSession();

  if (!session) {
    redirect("/login?role=student");
  }

  const role = (session.role || "").toUpperCase();
  if (role === "STUDENT") {
    redirect("/student/dashboard");
  }
  if (role === "PARENT" || role === "GUARDIAN") {
    redirect("/parent");
  }

  // Ensure only the Student Portal login or dashboard opens
  redirect("/login?role=student");
  return null;
}

function PortalEntryFallback() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#EEF1F5] text-sm text-[#64748B]">
      Opening Student Portal…
    </main>
  );
}

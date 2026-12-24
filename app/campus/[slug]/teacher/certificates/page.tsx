import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getTeacherSession } from "@/lib/auth/teacher-session";
import { TeacherCertificatesClient } from "./certificates-client";

export default async function TeacherCertificatesPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await connection();
  const { slug } = await params;
  const session = await getTeacherSession(slug);
  if (!session) {
    redirect(`/campus/${slug}/login`);
  }
  return <TeacherCertificatesClient />;
}

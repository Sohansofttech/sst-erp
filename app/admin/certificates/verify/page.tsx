import { redirect } from "next/navigation";

export default async function LegacyAdminCertificateVerifyRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const queryValue =
    (typeof params.query === "string" && params.query) ||
    (typeof params.code === "string" && params.code) ||
    (typeof params.cert === "string" && params.cert) ||
    (typeof params.v === "string" && params.v) ||
    "";

  if (queryValue.trim()) {
    redirect(`/verify?query=${encodeURIComponent(queryValue.trim())}`);
  }
  redirect("/verify");
}

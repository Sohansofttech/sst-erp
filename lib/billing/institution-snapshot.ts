export function getHistoricalInstitutionName(
  institution: { name: string } | null | undefined,
  snapshot: unknown,
) {
  if (institution?.name) return institution.name;
  if (snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)) {
    const name = (snapshot as Record<string, unknown>).name;
    if (typeof name === "string" && name.trim()) return name;
  }
  return "Archived institution";
}

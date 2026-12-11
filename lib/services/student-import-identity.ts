export function studentNamePhoneKey(
  name: string | null | undefined,
  phone: string | null | undefined,
): string | null {
  const normalizedName = (name || "").trim().replace(/\s+/g, " ").toLowerCase();
  const rawPhone = (phone || "").trim();
  if (!normalizedName || !/^\+?[0-9\s\-()]{7,18}$/.test(rawPhone)) return null;
  const digits = rawPhone.replace(/\D/g, "");
  if (digits.length < 7) return null;
  return JSON.stringify([normalizedName, digits]);
}

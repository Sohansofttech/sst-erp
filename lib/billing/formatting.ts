export function formatBillingAmount(amount: unknown, currency = "INR") {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(amount));
}

export function formatBillingPeriod(startsAt?: Date | null, endsAt?: Date | null) {
  if (!startsAt) return "Not recorded";
  const start = startsAt.toLocaleDateString("en-IN");
  return `${start} – ${endsAt ? endsAt.toLocaleDateString("en-IN") : "No expiry recorded"}`;
}

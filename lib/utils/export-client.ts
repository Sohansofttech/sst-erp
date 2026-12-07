/**
 * Client helper to download a CSV from the central, institution-scoped export
 * API. Passes the current filters through as query params. No CSV is generated
 * on the client — the server owns scoping, escaping and formula-injection
 * protection.
 */
export async function downloadCentralExport(
  type: string,
  params: Record<string, string | undefined> = {},
  filenameBase = "export"
): Promise<void> {
  const sp = new URLSearchParams({ type, format: "csv" });
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== "") sp.set(k, String(v));
  }
  const res = await fetch(`/api/admin/export?${sp.toString()}`);
  if (!res.ok) {
    let message = "Export failed.";
    try {
      const json = await res.json();
      message = json.error || message;
    } catch {}
    throw new Error(message);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filenameBase}_${Date.now()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
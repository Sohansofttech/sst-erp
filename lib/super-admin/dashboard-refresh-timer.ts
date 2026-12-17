export const DASHBOARD_AUTO_REFRESH_INTERVAL_MS = 600_000;

export function startDashboardRefreshTimer(
  refresh: () => void,
  isVisible: () => boolean,
  scheduler: Pick<typeof globalThis, "setInterval" | "clearInterval"> = globalThis,
): () => void {
  const timer = scheduler.setInterval(() => {
    if (isVisible()) refresh();
  }, DASHBOARD_AUTO_REFRESH_INTERVAL_MS);
  return () => scheduler.clearInterval(timer);
}

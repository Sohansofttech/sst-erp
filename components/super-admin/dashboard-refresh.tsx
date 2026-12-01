"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

export function DashboardRefresh({ retry = false }: { retry?: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      className="sa-button sa-button-secondary sa-refresh-button"
      disabled={pending}
      onClick={() => startTransition(() => router.refresh())}
    >
      <RefreshCw size={15} /> {pending ? "Refreshing…" : retry ? "Retry" : "Refresh"}
    </button>
  );
}

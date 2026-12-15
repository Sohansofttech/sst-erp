"use client";

import { useEffect, useRef, useState } from "react";
import { getHandoffReturnUrl } from "@/lib/subscriptions/handoff-navigation";

export function BillingHandoffConsumer() {
  const started = useRef(false);
  const [error, setError] = useState<{ message: string; returnUrl: string } | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const fragment = window.location.hash;
    const returnUrl = getHandoffReturnUrl(fragment, window.location.origin);
    const token = new URLSearchParams(fragment.slice(1)).get("handoff");
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    if (!token) {
      queueMicrotask(() => setError({
        message: "The billing handoff is missing or expired. Return to your institution portal and try again.",
        returnUrl,
      }));
      return;
    }

    void (async () => {
      try {
        const response = await fetch("/api/subscription/handoff/consume", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
          cache: "no-store",
          credentials: "same-origin",
        });
        const result = await response.json() as {
          success: boolean;
          error?: string;
          code?: string;
          correlationId?: string;
          data?: { redirectUrl: string };
        };
        if (!response.ok || !result.success || result.data?.redirectUrl !== "/subscriptions/plans") {
          const reference = [result.code, result.correlationId].filter(Boolean).join(" · ");
          throw new Error(
            `${result.error || "The billing handoff could not be verified."}${reference ? ` (${reference})` : ""}`,
          );
        }
        window.location.replace(result.data.redirectUrl);
      } catch (cause) {
        setError({
          message: cause instanceof Error ? cause.message : "The billing handoff could not be verified.",
          returnUrl,
        });
      }
    })();
  }, []);

  if (!error) return null;
  return (
    <main className="mx-auto max-w-xl p-8 text-center">
      <h1 className="text-xl font-semibold">Secure sign-in handoff</h1>
        <p className="mt-2 text-sm text-slate-600" role="alert">
        {error.message}
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-4 text-sm">
          <a className="font-medium text-blue-700 underline" href={error.returnUrl}>
            Return to institution portal and try again
          </a>
          <a className="font-medium text-blue-700 underline" href="/subscriptions/plans">
            Open Subscription Center if already signed in
          </a>
      </div>
    </main>
  );
}

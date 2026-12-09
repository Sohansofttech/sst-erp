"use client";

import { useEffect, useRef, useState } from "react";
import { withHandoffReturnOrigin } from "@/lib/subscriptions/handoff-navigation";

export function BillingHandoffRedirect() {
  const started = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    void fetch("/api/subscription/handoff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      cache: "no-store",
    })
      .then(async (response) => {
        const result = await response.json() as {
          success: boolean;
          error?: string;
          code?: string;
          correlationId?: string;
          data?: { redirectUrl: string };
        };
        if (!response.ok || !result.success || !result.data?.redirectUrl) {
          const reference = [result.code, result.correlationId].filter(Boolean).join(" · ");
          throw new Error(
            `${result.error || "Could not securely open the Subscription Center."}${reference ? ` (${reference})` : ""}`,
          );
        }
        window.location.replace(withHandoffReturnOrigin(result.data.redirectUrl, window.location.origin));
      })
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "Could not securely open the Subscription Center.");
      });
  }, []);

  return (
    <main className="mx-auto max-w-xl p-8 text-center">
      <h1 className="text-xl font-semibold">Opening Subscription Center</h1>
      <p className="mt-2 text-sm text-slate-600">
        {error || "Preparing a secure, short-lived sign-in handoff…"}
      </p>
      {error ? (
        <button
          type="button"
          className="mt-4 rounded bg-slate-900 px-4 py-2 text-sm text-white"
          onClick={() => window.location.reload()}
        >
          Try again
        </button>
      ) : null}
    </main>
  );
}

"use client";

import { useRef, useState } from "react";
import { getHandoffReturnUrl } from "@/lib/subscriptions/handoff-navigation";

export function BillingHandoffConsumer() {
  const started = useRef(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [returnUrl, setReturnUrl] = useState("/admin/subscriptions");

  const continueToBilling = async () => {
    if (started.current) return;
    started.current = true;
    setAttempted(true);
    const fragment = window.location.hash;
    setReturnUrl(getHandoffReturnUrl(fragment, window.location.origin));
    const token = new URLSearchParams(fragment.slice(1)).get("handoff");
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    if (!token) {
      setError("The billing handoff is missing or expired. Return to your institution portal and try again.");
      return;
    }

    setPending(true);
    setError("");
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
      if (!response.ok || !result.success || result.data?.redirectUrl !== "/subscriptions") {
        const reference = [result.code, result.correlationId].filter(Boolean).join(" · ");
        throw new Error(
          `${result.error || "The billing handoff could not be verified."}${reference ? ` (${reference})` : ""}`,
        );
      }
      window.location.replace(result.data.redirectUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The billing handoff could not be verified.");
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="mx-auto max-w-xl p-8 text-center">
      <h1 className="text-xl font-semibold">Secure sign-in handoff</h1>
      <p className="mt-2 text-sm text-slate-600" role={error ? "alert" : undefined}>
        {error || "Only continue if you just opened this page from your institution portal."}
      </p>
      <button
        type="button"
        className="mt-4 rounded bg-slate-900 px-4 py-2 text-sm text-white disabled:opacity-60"
        disabled={pending || attempted}
        onClick={() => void continueToBilling()}
      >
        {pending ? "Verifying…" : "Continue to Subscription Center"}
      </button>
      {error ? (
        <div className="mt-4 flex flex-wrap justify-center gap-4 text-sm">
          <a className="font-medium text-blue-700 underline" href={returnUrl}>
            Return to institution portal and try again
          </a>
          <a className="font-medium text-blue-700 underline" href="/subscriptions">
            Open Subscription Center if already signed in
          </a>
        </div>
      ) : null}
    </main>
  );
}

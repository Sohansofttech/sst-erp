"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export function BillingHandoffConsumer() {
  const router = useRouter();
  const started = useRef(false);
  const handoffToken = useRef<string | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [attempted, setAttempted] = useState(false);

  useEffect(() => {
    handoffToken.current = new URLSearchParams(window.location.hash.slice(1)).get("handoff");
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const continueToBilling = async () => {
    if (started.current) return;
    started.current = true;
    setAttempted(true);
    const token = handoffToken.current ||
      new URLSearchParams(window.location.hash.slice(1)).get("handoff");
    handoffToken.current = null;
    window.history.replaceState(null, "", window.location.pathname);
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
        data?: { redirectUrl: string };
      };
      if (!response.ok || !result.success || !result.data?.redirectUrl) {
        throw new Error(result.error || "The billing handoff could not be verified.");
      }
      router.replace(result.data.redirectUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The billing handoff could not be verified.");
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="mx-auto max-w-xl p-8 text-center">
      <h1 className="text-xl font-semibold">Secure sign-in handoff</h1>
      <p className="mt-2 text-sm text-slate-600">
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
    </main>
  );
}

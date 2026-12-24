"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ShieldCheck,
  Search,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Building2,
  Calendar,
  Award,
} from "lucide-react";

interface PublicCertificateMetadata {
  certificateNumber: string;
  verificationCode: string | null;
  certificateType: string;
  title: string;
  recipientName: string;
  institutionName: string;
  issuedDate: string | null;
  status: "ACTIVE" | "REVOKED";
  isRevoked: boolean;
}

interface VerifyResponseState {
  verified: boolean;
  certificate: PublicCertificateMetadata | null;
  error?: string;
}

function PublicVerifyContent() {
  const searchParams = useSearchParams();
  const initialQuery =
    searchParams.get("query") ||
    searchParams.get("cert") ||
    searchParams.get("code") ||
    searchParams.get("v") ||
    "";

  const [searchTerm, setSearchTerm] = useState(initialQuery);
  const [activeQuery, setActiveQuery] = useState(initialQuery);
  const [result, setResult] = useState<VerifyResponseState | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const q = activeQuery.trim();
    if (!q) {
      setResult(null);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    fetch(`/api/public/certificates/verify?query=${encodeURIComponent(q)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (cancelled) return;
        if (res.ok && json?.success && json?.data?.certificate) {
          setResult({
            verified: Boolean(json.verified),
            certificate: json.data.certificate,
          });
        } else {
          setResult({
            verified: false,
            certificate: null,
            error:
              json?.error ||
              "No issued certificate matched the provided certificate number or verification code.",
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResult({
            verified: false,
            certificate: null,
            error: "Unable to verify credential right now. Please try again later.",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeQuery]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchTerm.trim();
    if (!q) return;
    setActiveQuery(q);
  };

  const hasSearched = Boolean(activeQuery.trim());
  const cert = result?.certificate;

  return (
    <div className="min-h-screen bg-[#F8FAFC] py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="bg-[#123B5A] text-white rounded-2xl p-6 sm:p-8 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-6 h-6 text-[#F5A000]" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">
                Public Certificate Verification Registry
              </h1>
              <p className="text-xs text-slate-200 mt-0.5">
                Verify the authenticity of institutional credentials by exact certificate number or verification code.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Enter exact Certificate No. or Verification Code"
                aria-label="Certificate number or verification code"
                className="w-full h-10 pl-9 pr-3 rounded-lg bg-white text-[#0F172A] text-xs font-medium placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F5A000]"
              />
            </div>
            <button
              type="submit"
              disabled={!searchTerm.trim() || isLoading}
              className="h-10 px-5 rounded-lg bg-[#F5A000] text-[#0F172A] text-xs font-bold hover:bg-[#e59400] disabled:opacity-60 transition-colors cursor-pointer shrink-0"
            >
              {isLoading ? "Verifying..." : "Verify Credential"}
            </button>
          </form>
        </div>

        {hasSearched && !isLoading && result && (
          <div>
            {!cert ? (
              <div className="bg-white rounded-xl border border-red-200 p-8 text-center space-y-2 shadow-xs">
                <XCircle className="w-9 h-9 text-red-500 mx-auto" />
                <h2 className="text-sm font-bold text-[#1E293B]">
                  Certificate Not Found
                </h2>
                <p className="text-xs text-[#64748B] max-w-md mx-auto">
                  {result.error}
                </p>
              </div>
            ) : (
              <div
                className={`bg-white rounded-xl border shadow-xs overflow-hidden ${
                  cert.isRevoked ? "border-red-200" : "border-emerald-200"
                }`}
              >
                <div
                  className={`px-6 py-4 border-b flex items-center justify-between gap-3 ${
                    cert.isRevoked
                      ? "bg-red-50 border-red-100 text-red-900"
                      : "bg-emerald-50 border-emerald-100 text-emerald-900"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {cert.isRevoked ? (
                      <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                    )}
                    <div>
                      <span className="text-xs font-extrabold uppercase tracking-wider block">
                        Status: {cert.isRevoked ? "REVOKED" : "VERIFIED / VALID"}
                      </span>
                      <span className="text-[11px] font-mono">
                        {cert.certificateNumber}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#94A3B8]">
                      Recipient Name
                    </span>
                    <p className="font-bold text-[#1E293B] mt-0.5">{cert.recipientName}</p>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#94A3B8] flex items-center gap-1">
                      <Building2 className="w-3 h-3" /> Issuing Institution
                    </span>
                    <p className="font-bold text-[#1E293B] mt-0.5">{cert.institutionName}</p>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#94A3B8] flex items-center gap-1">
                      <Award className="w-3 h-3" /> Certificate
                    </span>
                    <p className="font-semibold text-[#1E293B] mt-0.5">
                      {cert.title} ({cert.certificateType})
                    </p>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#94A3B8] flex items-center gap-1">
                      <Calendar className="w-3 h-3" /> Issued Date
                    </span>
                    <p className="font-semibold text-[#1E293B] mt-0.5">
                      {cert.issuedDate
                        ? new Date(cert.issuedDate).toLocaleDateString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })
                        : "—"}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function PublicVerifyPage() {
  return (
    <Suspense fallback={null}>
      <PublicVerifyContent />
    </Suspense>
  );
}

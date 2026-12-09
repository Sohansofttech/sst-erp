"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Alert } from "@/components/ui/alert";
import {
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Upload,
  Trash2,
  Signature,
  FileText,
  Hash,
} from "lucide-react";

interface ReceiptConfig {
  receiptPrefix: string;
  includeAcademicYearInNumber: boolean;
  sequencePadding: number;
  resetPerAcademicPeriod: boolean;
  defaultCopyMode: "SINGLE" | "DUAL";
  receiptHeading: string;
  headerSubtitle: string | null;
  copyLabelPrimary: string;
  copyLabelSecondary: string;
  singleCopyTopLabel: string;
  jurisdictionText: string | null;
  legalExemptionNote: string | null;
  computerGeneratedNote: string | null;
  signatoryLabel: string | null;
  showGeneratedBy: boolean;
  showWatermark: boolean;
  defaultSignatureAssetId: string | null;
}

interface SignatureAsset {
  id: string;
  label: string | null;
  mimeType: string;
  byteLength: number;
  createdAt: string;
}

interface SettingsResponse {
  config: ReceiptConfig;
  signatures: SignatureAsset[];
  numberingPreview: string;
  periodKey: string;
  nextSequence: number;
}

const EMPTY_CONFIG: ReceiptConfig = {
  receiptPrefix: "REC",
  includeAcademicYearInNumber: true,
  sequencePadding: 6,
  resetPerAcademicPeriod: false,
  defaultCopyMode: "DUAL",
  receiptHeading: "Academic Fee",
  headerSubtitle: null,
  copyLabelPrimary: "COLLEGE COPY",
  copyLabelSecondary: "STUDENT COPY",
  singleCopyTopLabel: "STUDENT DUPLICATE COPY",
  jurisdictionText: null,
  legalExemptionNote: null,
  computerGeneratedNote: null,
  signatoryLabel: "Authorised Signatory",
  showGeneratedBy: true,
  showWatermark: true,
  defaultSignatureAssetId: null,
};

function nullable(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function ReceiptTemplateSettings() {
  const [config, setConfig] = useState<ReceiptConfig>(EMPTY_CONFIG);
  const [signatures, setSignatures] = useState<SignatureAsset[]>([]);
  const [numberingPreview, setNumberingPreview] = useState("REC-000001");
  const [periodKey, setPeriodKey] = useState("GLOBAL");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [signatureFile, setSignatureFile] = useState<File | null>(null);
  const [setAsDefault, setSetAsDefault] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/fees/receipt-settings", {
        cache: "no-store",
        credentials: "same-origin",
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) {
        throw new Error(json?.error || "Failed to load receipt settings.");
      }
      const data = json.data as SettingsResponse;
      setConfig(data.config);
      setSignatures(data.signatures || []);
      setNumberingPreview(data.numberingPreview);
      setPeriodKey(data.periodKey);
    } catch (err: any) {
      setError(err?.message || "Failed to load receipt settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const update = <K extends keyof ReceiptConfig>(key: K, value: ReceiptConfig[K]) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch("/api/admin/fees/receipt-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(config),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) {
        throw new Error(json?.error || "Failed to save receipt settings.");
      }
      setConfig(json.data.config as ReceiptConfig);
      setSuccess("Receipt template configuration saved.");
      await load();
    } catch (err: any) {
      setError(err?.message || "Failed to save receipt settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleUpload = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!signatureFile) {
      setError("Choose a signature image first.");
      return;
    }
    setUploading(true);
    setError(null);
    setSuccess(null);
    try {
      const form = new FormData();
      form.append("file", signatureFile);
      form.append("label", config.signatoryLabel || "Authorised Signatory");
      if (setAsDefault) form.append("setDefault", "1");

      const response = await fetch("/api/admin/fees/receipt-settings/signature", {
        method: "POST",
        body: form,
        credentials: "same-origin",
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) {
        throw new Error(json?.error || "Failed to upload signature.");
      }
      setSignatureFile(null);
      setSuccess("Signature uploaded and applied to receipts.");
      await load();
    } catch (err: any) {
      setError(err?.message || "Failed to upload signature.");
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteSignature = async (id: string) => {
    if (!confirm("Remove this signature from future receipts?")) return;
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch(
        `/api/admin/fees/receipt-settings/signature?id=${encodeURIComponent(id)}`,
        { method: "DELETE", credentials: "same-origin" }
      );
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) {
        throw new Error(json?.error || "Failed to remove signature.");
      }
      setSuccess("Signature removed.");
      await load();
    } catch (err: any) {
      setError(err?.message || "Failed to remove signature.");
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <Alert variant="error" className="animate-in fade-in duration-300">
          <AlertTriangle className="w-4 h-4 mr-2" />
          {error}
        </Alert>
      )}
      {success && (
        <Alert variant="success" className="animate-in fade-in duration-300">
          <CheckCircle2 className="w-4 h-4 mr-2" />
          {success}
        </Alert>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-[#F5A000]" />
              Fee Receipt Template
            </CardTitle>
            <p className="text-sm text-[#64748B] mt-1">
              Configurable heading, copies, signatory and legal notes shared by every fee receipt
              (manual entry, online payments and gateway webhooks).
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </CardHeader>

        <form onSubmit={handleSave}>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Input
                label="Receipt Prefix"
                value={config.receiptPrefix}
                onChange={(e) => update("receiptPrefix", e.target.value.toUpperCase().slice(0, 16))}
                helperText="e.g. REC, CSA"
              />
              <Select
                label="Copy Mode"
                value={config.defaultCopyMode}
                onChange={(e) =>
                  update("defaultCopyMode", e.target.value === "SINGLE" ? "SINGLE" : "DUAL")
                }
                options={[
                  { value: "DUAL", label: "Dual copy (college + student)" },
                  { value: "SINGLE", label: "Single copy" },
                ]}
              />
              <Input
                label="Sequence Padding"
                type="number"
                min={4}
                max={10}
                value={config.sequencePadding}
                onChange={(e) => update("sequencePadding", Number(e.target.value) || 6)}
                helperText="Digits in the receipt number"
              />
              <div className="flex flex-col gap-2 pt-6">
                <label className="flex items-center gap-2 text-sm text-[#1E293B]">
                  <input
                    type="checkbox"
                    checked={config.includeAcademicYearInNumber}
                    onChange={(e) => update("includeAcademicYearInNumber", e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  Include period in number
                </label>
                <label className="flex items-center gap-2 text-sm text-[#1E293B]">
                  <input
                    type="checkbox"
                    checked={config.resetPerAcademicPeriod}
                    onChange={(e) => update("resetPerAcademicPeriod", e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  Reset sequence per academic period
                </label>
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-slate-50 px-4 py-3 text-sm text-[#475569] flex items-start gap-2">
              <Hash className="w-4 h-4 mt-0.5 text-[#F5A000]" />
              <div>
                Next receipt number:{" "}
                <span className="font-mono font-semibold text-[#0F172A]">{numberingPreview}</span>{" "}
                <span className="text-xs text-[#64748B]">
                  (period {periodKey}, concurrency-safe sequence)
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Receipt Heading"
                value={config.receiptHeading}
                onChange={(e) => update("receiptHeading", e.target.value)}
              />
              <Input
                label="Header Subtitle"
                value={config.headerSubtitle || ""}
                onChange={(e) => update("headerSubtitle", e.target.value)}
                placeholder="Optional line below the heading"
              />
              <Input
                label="Primary Copy Label"
                value={config.copyLabelPrimary}
                onChange={(e) => update("copyLabelPrimary", e.target.value)}
              />
              <Input
                label="Secondary Copy Label"
                value={config.copyLabelSecondary}
                onChange={(e) => update("copyLabelSecondary", e.target.value)}
              />
              <Input
                label="Single Copy Label"
                value={config.singleCopyTopLabel}
                onChange={(e) => update("singleCopyTopLabel", e.target.value)}
              />
              <Input
                label="Signatory Label"
                value={config.signatoryLabel || ""}
                onChange={(e) => update("signatoryLabel", e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="block text-[13px] font-medium text-foreground">
                  Computer Generated Note
                </label>
                <textarea
                  value={config.computerGeneratedNote || ""}
                  onChange={(e) => update("computerGeneratedNote", nullable(e.target.value))}
                  rows={3}
                  className="w-full rounded-xl border border-input bg-card px-3.5 py-2 text-sm text-foreground shadow-xs focus:border-ring focus:outline-none focus:ring-3 focus:ring-ring/25"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-[13px] font-medium text-foreground">
                  Jurisdiction Text
                </label>
                <textarea
                  value={config.jurisdictionText || ""}
                  onChange={(e) => update("jurisdictionText", nullable(e.target.value))}
                  rows={3}
                  className="w-full rounded-xl border border-input bg-card px-3.5 py-2 text-sm text-foreground shadow-xs focus:border-ring focus:outline-none focus:ring-3 focus:ring-ring/25"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-[13px] font-medium text-foreground">
                  Legal Exemption Note
                </label>
                <textarea
                  value={config.legalExemptionNote || ""}
                  onChange={(e) => update("legalExemptionNote", nullable(e.target.value))}
                  rows={3}
                  className="w-full rounded-xl border border-input bg-card px-3.5 py-2 text-sm text-foreground shadow-xs focus:border-ring focus:outline-none focus:ring-3 focus:ring-ring/25"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5">
              <label className="flex items-center gap-2 text-sm text-[#1E293B]">
                <input
                  type="checkbox"
                  checked={config.showGeneratedBy}
                  onChange={(e) => update("showGeneratedBy", e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Show generated-by line
              </label>
              <label className="flex items-center gap-2 text-sm text-[#1E293B]">
                <input
                  type="checkbox"
                  checked={config.showWatermark}
                  onChange={(e) => update("showWatermark", e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Show PAID watermark
              </label>
            </div>
          </CardContent>
          <CardFooter className="flex justify-end border-t border-[#E2E8F0]">
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save Receipt Template"}
            </Button>
          </CardFooter>
        </form>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Signature className="w-5 h-5 text-[#F5A000]" />
            Authorised Signature
          </CardTitle>
          <p className="text-sm text-[#64748B] mt-1">
            Upload a PNG, JPEG or WebP signature (max 512 KB). The default signature is printed on
            generated receipt PDFs.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleUpload} className="flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1">
              <label className="block text-[13px] font-medium text-foreground mb-1.5">
                Signature Image
              </label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => setSignatureFile(e.target.files?.[0] || null)}
                className="block w-full text-sm text-[#475569] file:mr-3 file:rounded-lg file:border-0 file:bg-[#F5A000] file:px-3 file:py-2 file:text-sm file:font-semibold file:text-white hover:file:bg-[#d98c00]"
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-[#1E293B] sm:mb-2">
              <input
                type="checkbox"
                checked={setAsDefault}
                onChange={(e) => setSetAsDefault(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Set as default
            </label>
            <Button type="submit" disabled={uploading || !signatureFile}>
              <Upload className="w-4 h-4 mr-1.5" />
              {uploading ? "Uploading..." : "Upload Signature"}
            </Button>
          </form>

          {signatures.length === 0 ? (
            <p className="text-sm text-[#64748B]">No signature images uploaded yet.</p>
          ) : (
            <div className="space-y-2">
              {signatures.map((asset) => {
                const isDefault = config.defaultSignatureAssetId === asset.id;
                return (
                  <div
                    key={asset.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0F172A] truncate">
                        {asset.label || "Signature"} {isDefault && (
                          <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            DEFAULT
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-[#64748B]">
                        {asset.mimeType} · {Math.round(asset.byteLength / 1024)} KB ·{" "}
                        {new Date(asset.createdAt).toLocaleDateString("en-IN")}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleDeleteSignature(asset.id)}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

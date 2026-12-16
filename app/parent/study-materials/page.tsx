"use client";

import React, { useEffect, useState } from "react";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { Card } from "@/components/shared/Card";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/shared/Button";
import { BookOpen, ExternalLink, FileText } from "lucide-react";

export default function ParentStudyMaterialsPage() {
  const [selectedChildId, setSelectedChildId] = useState("");
  const [materials, setMaterials] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("erp_active_child_id");
      if (stored) setSelectedChildId(stored);
    }
    const handleChildChanged = (e: any) => {
      if (e.detail?.childId) setSelectedChildId(e.detail.childId);
    };
    window.addEventListener("activeChildChanged", handleChildChanged);
    return () => window.removeEventListener("activeChildChanged", handleChildChanged);
  }, []);

  const fetchMaterials = async (childId: string) => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`/api/student/lms?studentId=${encodeURIComponent(childId)}`);
      const json = await res.json();
      if (json.success && json.data) {
        setMaterials(json.data.materials || []);
      } else {
        setError(json.error || "Unable to load study materials.");
      }
    } catch {
      setError("Network error while loading study materials.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedChildId) {
      void fetchMaterials(selectedChildId);
    } else {
      setLoading(false);
    }
  }, [selectedChildId]);

  return (
    <PortalLayout
      portalType="PARENT"
      pageTitle="Child Study Materials & Notes"
      selectedChildId={selectedChildId}
      onSelectChild={(id) => setSelectedChildId(id)}
    >
      {!selectedChildId ? (
        <Card className="p-8 text-center bg-white border border-[#CBD5E1]">
          <BookOpen className="w-10 h-10 text-[#F5A000] mx-auto mb-3" />
          <h2 className="text-base font-bold text-[#1E293B]">No Linked Child Selected</h2>
          <p className="text-xs text-[#64748B] mt-1 max-w-md mx-auto">
            Select a linked child in the header switcher to inspect their published notes, slides, and reference links.
          </p>
        </Card>
      ) : loading ? (
        <div className="flex flex-col items-center justify-center py-16">
          <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mb-3" />
          <p className="text-xs font-semibold text-[#64748B]">Loading study materials...</p>
        </div>
      ) : error ? (
        <Card className="p-6 text-center border-red-200 bg-red-50">
          <p className="text-sm font-bold text-red-800">{error}</p>
        </Card>
      ) : (
        <Card title={`Published Study Resources (${materials.length})`}>
          {materials.length === 0 ? (
            <p className="text-xs text-[#64748B] py-8 text-center">
              No published study materials are available for this child yet.
            </p>
          ) : (
            <div className="space-y-3">
              {materials.map((m) => (
                <div
                  key={m.id}
                  className="p-4 rounded-xl border border-[#E2E8F0] bg-[#EEF1F5]/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="p-2.5 rounded-lg bg-white border border-[#E2E8F0] text-[#F5A000]">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold px-2 py-0.5 rounded bg-[#FEF3C7] text-[#D97706]">
                          {m.subjectCode}
                        </span>
                        <h4 className="text-sm font-bold text-[#1E293B]">{m.title}</h4>
                        {m.unitNumber && (
                          <Badge variant="neutral" size="sm">Unit {m.unitNumber}</Badge>
                        )}
                      </div>
                      <p className="text-xs text-[#64748B] mt-1">{m.description || m.subjectName}</p>
                      <p className="text-[11px] text-[#94A3B8] mt-1">
                        Uploaded {new Date(m.uploadedAt).toLocaleDateString()} • {m.fileType}
                      </p>
                    </div>
                  </div>

                  {m.allowDownload === false ? (
                    <Badge variant="neutral" size="sm">
                      View Only (Downloads Disabled)
                    </Badge>
                  ) : (
                    <a href={m.fileUrl} target="_blank" rel="noreferrer">
                      <Button variant="outline" size="sm" icon={<ExternalLink className="w-3.5 h-3.5" />}>
                        Open / Download
                      </Button>
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </PortalLayout>
  );
}

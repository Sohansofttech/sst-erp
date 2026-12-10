"use client";

import React, { Suspense } from "react";
import { useInstitution } from "@/lib/store";
import FinancialDashboard from "@/components/admin/financial-dashboard/FinancialDashboard";

function FinancialDashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-8 bg-slate-200 rounded w-1/4" />
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {[...Array(5)].map((_, i) => (
          <div key={i} className="h-24 bg-slate-200 rounded" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="h-96 bg-slate-200 rounded" />
        <div className="h-96 bg-slate-200 rounded" />
      </div>
      <div className="h-64 bg-slate-200 rounded" />
      <div className="h-64 bg-slate-200 rounded" />
    </div>
  );
}

export default function FinancialDashboardPage() {
  const { profile } = useInstitution();

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">Financial Dashboard</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Fee collections, outstanding balances, expenses & opening balances by PUC
          </p>
        </div>
      </div>

      <Suspense fallback={<FinancialDashboardSkeleton />}>
        <FinancialDashboard institutionId={profile?.id || ""} />
      </Suspense>
    </div>
  );
}
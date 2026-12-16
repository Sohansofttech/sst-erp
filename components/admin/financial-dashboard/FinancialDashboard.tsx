"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import {
  GraduationCap,
  CreditCard,
  AlertTriangle,
  TrendingUp,
  DollarSign,
  Receipt,
  FileText,
  Download,
  RefreshCw,
  Filter,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
} from "recharts";

const COLORS = {
  "1st PUC": "#16466C",
  "2nd PUC": "#F5A000",
  Combined: "#10B981",
  expenses: "#EF4444",
  collected: "#16A34A",
  outstanding: "#F59E0B",
  overdue: "#EF4444",
};

interface FinancialDashboardProps {
  institutionId: string;
}

type DirectoryStatusFilter = "ALL" | "PAID" | "OUTSTANDING" | "OPENING_BALANCE";
const PIE_PALETTE = ["#16466C", "#F5A000", "#10B981", "#EF4444", "#8B5CF6", "#EC4899", "#06B6D4", "#84CC16"];

export default function FinancialDashboard({ institutionId }: FinancialDashboardProps) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activePuc, setActivePuc] = useState<"1st PUC" | "2nd PUC" | "Combined">("Combined");
  const [directoryData, setDirectoryData] = useState<any[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [directoryFilter, setDirectoryFilter] = useState<DirectoryStatusFilter>("ALL");
  const [selectedStudent, setSelectedStudent] = useState<any | null>(null);
  const [dirPage, setDirPage] = useState(1);
  const dirPageSize = 20;
  const dashAbortRef = useRef<AbortController | null>(null);
  const dirAbortRef = useRef<AbortController | null>(null);

  const fetchDashboard = async () => {
    dashAbortRef.current?.abort();
    const controller = new AbortController();
    dashAbortRef.current = controller;
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`/api/admin/financial-dashboard`, {
        cache: "no-store",
        credentials: "include",
        signal: controller.signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data) {
        throw new Error(json?.error || `Failed to load dashboard (HTTP ${res.status})`);
      }
      setData(json.data);
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      setError(err?.message || "Network error loading financial dashboard.");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  };

  const fetchDirectory = async (puc?: "1st PUC" | "2nd PUC") => {
    dirAbortRef.current?.abort();
    const controller = new AbortController();
    dirAbortRef.current = controller;
    try {
      setLoadingDirectory(true);
      setDirectoryError(null);
      const url = new URL(`/api/admin/financial-dashboard/directory`, window.location.origin);
      if (puc) url.searchParams.set("puc", puc);
      const res = await fetch(url, {
        cache: "no-store",
        credentials: "include",
        signal: controller.signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !Array.isArray(json?.data)) {
        throw new Error(json?.error || `Failed to load student directory (HTTP ${res.status})`);
      }
      setDirectoryData(json.data);
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      console.warn("Failed to load directory:", err);
      setDirectoryError(err?.message || "Unable to load student fee directory.");
    } finally {
      if (!controller.signal.aborted) {
        setLoadingDirectory(false);
      }
    }
  };

  useEffect(() => {
    fetchDashboard();
    return () => {
      dashAbortRef.current?.abort();
    };
  }, [institutionId]);

  useEffect(() => {
    setDirPage(1);
    fetchDirectory(activePuc === "Combined" ? undefined : activePuc);
    return () => {
      dirAbortRef.current?.abort();
    };
  }, [activePuc]);

  const filteredDirectory = useMemo(() => {
    if (directoryFilter === "ALL") return directoryData;
    if (directoryFilter === "PAID") {
      return directoryData.filter((s) => Number(s.totalOutstanding || 0) <= 0 && Number(s.totalFeeDemand || 0) > 0);
    }
    if (directoryFilter === "OUTSTANDING") {
      return directoryData.filter((s) => Number(s.totalOutstanding || 0) > 0);
    }
    if (directoryFilter === "OPENING_BALANCE") {
      return directoryData.filter((s) => Number(s.openingBalance || 0) > 0);
    }
    return directoryData;
  }, [directoryData, directoryFilter]);

  const selectDirectoryFilter = (next: DirectoryStatusFilter) => {
    setDirPage(1);
    setDirectoryFilter((prev) => (prev === next && next !== "ALL" ? "ALL" : next));
    if (typeof document !== "undefined") {
      document.getElementById("financial-student-directory")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold text-slate-900">Financial Dashboard</h1>
          <RefreshCw className="w-5 h-5 text-slate-500 animate-spin" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <Card key={i} className="animate-pulse"><CardContent className="p-6 h-24" /></Card>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 text-center text-red-600">
        <AlertTriangle className="w-8 h-8 mx-auto mb-2" />
        <p>{error}</p>
        <Button onClick={fetchDashboard} className="mt-4">Retry</Button>
      </div>
    );
  }

  const summary = data;
  const puc1 = summary.pucBreakdown["1st PUC"];
  const puc2 = summary.pucBreakdown["2nd PUC"];
  const combined = summary.combinedPuc;
  const expenses = summary.expenses;

  const activeSummary = activePuc === "1st PUC" ? puc1 : activePuc === "2nd PUC" ? puc2 : combined;

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(val);

  const formatNumber = (val: number) => new Intl.NumberFormat("en-IN").format(val);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">Financial Dashboard</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Fee collections, outstanding balances, expenses & opening balances by PUC
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchDashboard}>
            <RefreshCw className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      {/* PUC Selector Tabs */}
      <Tabs value={activePuc} onValueChange={setActivePuc as any} className="w-full">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="Combined">Combined PUC</TabsTrigger>
          <TabsTrigger value="1st PUC">1st PUC</TabsTrigger>
          <TabsTrigger value="2nd PUC">2nd PUC</TabsTrigger>
        </TabsList>
      </Tabs>

      {/* KPI Cards (interactive filters jumping to Student Fee Directory) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <button
          type="button"
          data-button-style="preserve"
          aria-pressed={directoryFilter === "ALL"}
          onClick={() => selectDirectoryFilter("ALL")}
          className={`rounded-[6px] border border-l-4 border-l-[#16466C] bg-white p-4 text-left shadow-xs transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A] ${
            directoryFilter === "ALL" ? "ring-1 ring-[#16466C]/30 bg-slate-50/70" : "border-[#E2E8F0] hover:bg-slate-50"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Students</span>
            <GraduationCap className="w-5 h-5 text-[#16466C]" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{formatNumber(activeSummary.studentCount)}</div>
          <div className="text-xs text-slate-500">{activePuc} Enrolled</div>
        </button>

        <button
          type="button"
          data-button-style="preserve"
          aria-pressed={directoryFilter === "ALL"}
          onClick={() => selectDirectoryFilter("ALL")}
          className="rounded-[6px] border border-[#E2E8F0] border-l-4 border-l-[#16A34A] bg-white p-4 text-left shadow-xs transition-all hover:bg-slate-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Fee Demand</span>
            <DollarSign className="w-5 h-5 text-[#16A34A]" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{formatCurrency(activeSummary.totalFeeDemand)}</div>
          <div className="text-xs text-slate-500">Total Invoiced</div>
        </button>

        <button
          type="button"
          data-button-style="preserve"
          aria-pressed={directoryFilter === "PAID"}
          onClick={() => selectDirectoryFilter("PAID")}
          className={`rounded-[6px] border border-l-4 border-l-[#10B981] bg-white p-4 text-left shadow-xs transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A] ${
            directoryFilter === "PAID" ? "ring-2 ring-[#10B981]/50 bg-emerald-50/40" : "border-[#E2E8F0] hover:bg-slate-50"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Collected</span>
            <CreditCard className="w-5 h-5 text-[#10B981]" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{formatCurrency(activeSummary.totalCollected)}</div>
          <div className="text-xs text-slate-500">
            {activeSummary.collectionRate}% Collection Rate
          </div>
        </button>

        <button
          type="button"
          data-button-style="preserve"
          aria-pressed={directoryFilter === "OUTSTANDING"}
          onClick={() => selectDirectoryFilter("OUTSTANDING")}
          className={`rounded-[6px] border border-l-4 border-l-[#F59E0B] bg-white p-4 text-left shadow-xs transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A] ${
            directoryFilter === "OUTSTANDING" ? "ring-2 ring-[#F59E0B]/50 bg-amber-50/40" : "border-[#E2E8F0] hover:bg-slate-50"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Outstanding</span>
            <AlertTriangle className="w-5 h-5 text-[#F59E0B]" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{formatCurrency(activeSummary.totalOutstanding)}</div>
          <div className="text-xs text-slate-500">
            Overdue: {formatCurrency(activeSummary.totalOverdue)}
          </div>
        </button>

        <button
          type="button"
          data-button-style="preserve"
          aria-pressed={directoryFilter === "OPENING_BALANCE"}
          onClick={() => selectDirectoryFilter("OPENING_BALANCE")}
          className={`rounded-[6px] border border-l-4 border-l-[#8B5CF6] bg-white p-4 text-left shadow-xs transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A] ${
            directoryFilter === "OPENING_BALANCE" ? "ring-2 ring-[#8B5CF6]/50 bg-purple-50/40" : "border-[#E2E8F0] hover:bg-slate-50"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Opening Balances</span>
            <FileText className="w-5 h-5 text-[#8B5CF6]" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{formatCurrency(activeSummary.openingBalances)}</div>
          <div className="text-xs text-slate-500">
            Verified: {formatCurrency(activeSummary.verifiedOpeningBalances)} • Pending: {formatCurrency(activeSummary.pendingOpeningBalances)}
          </div>
        </button>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Fee Breakdown Bar Chart */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <BarChart className="w-4 h-4 text-slate-600" />
              Fee Demand vs Collection by PUC
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart
                data={[
                  { name: "1st PUC", demand: puc1.totalFeeDemand, collected: puc1.totalCollected, outstanding: puc1.totalOutstanding },
                  { name: "2nd PUC", demand: puc2.totalFeeDemand, collected: puc2.totalCollected, outstanding: puc2.totalOutstanding },
                  { name: "Combined", demand: combined.totalFeeDemand, collected: combined.totalCollected, outstanding: combined.totalOutstanding },
                ]}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" stroke="#64748B" fontSize={12} />
                <YAxis stroke="#64748B" fontSize={12} tickFormatter={formatCurrency} />
                <Tooltip
                  formatter={(value: any) => value !== undefined ? formatCurrency(value) : ""}
                  labelFormatter={(label: any) => label}
                />
                <Bar dataKey="demand" name="Fee Demand" fill={COLORS["1st PUC"]} radius={[4, 4, 0, 0]} />
                <Bar dataKey="collected" name="Collected" fill={COLORS.collected} radius={[4, 4, 0, 0]} />
                <Bar dataKey="outstanding" name="Outstanding" fill={COLORS.outstanding} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Collection Rate Pie Chart */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <PieChart className="w-4 h-4 text-slate-600" />
              Collection Status - {activePuc}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <PieChart>
                <Pie
                  data={[
                    { name: "Collected", value: activeSummary.totalCollected, fill: COLORS.collected },
                    { name: "Outstanding (Current)", value: Math.max(0, activeSummary.totalOutstanding - activeSummary.totalOverdue), fill: COLORS.outstanding },
                    { name: "Overdue", value: activeSummary.totalOverdue, fill: COLORS.overdue },
                  ]}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={100}
                  paddingAngle={2}
                  dataKey="value"
                  label={({ name, percent }: any) => `${name || ""} ${(percent * 100).toFixed(1)}%`}
                  labelLine={false}
                >
                  <Cell fill={COLORS.collected} />
                  <Cell fill={COLORS.outstanding} />
                  <Cell fill={COLORS.overdue} />
                </Pie>
                <Tooltip formatter={(value: any) => value !== undefined ? formatCurrency(value) : ""} />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Expenses Section */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-red-600" />
            Expenses Overview
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-6">
            <div className="p-4 bg-red-50 border border-red-100 rounded-xl">
              <div className="text-xs font-bold uppercase tracking-wider text-red-700">Total Expenses</div>
              <div className="text-xl font-black text-red-900 mt-1">{formatCurrency(expenses.totalAmount)}</div>
              <div className="text-xs text-red-600">{expenses.totalExpenses} transactions</div>
            </div>
            <div className="p-4 bg-amber-50 border border-amber-100 rounded-xl">
              <div className="text-xs font-bold uppercase tracking-wider text-amber-700">Pending Approval</div>
              <div className="text-xl font-black text-amber-900 mt-1">{formatCurrency(expenses.pendingApproval)}</div>
            </div>
                <div className="p-4 bg-blue-50 border border-blue-100 rounded-xl">
                  <div className="text-xs font-bold uppercase tracking-wider text-blue-700">Approved Unpaid</div>
                  <div className="text-xl font-black text-blue-900 mt-1">{formatCurrency(expenses.approvedUnpaid)}</div>
                </div>
                <div className="p-4 bg-green-50 border border-green-100 rounded-xl">
                  <div className="text-xs font-bold uppercase tracking-wider text-green-700">Paid</div>
                  <div className="text-xl font-black text-green-900 mt-1">{formatCurrency(expenses.paid)}</div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Expense by Category */}
                <ResponsiveContainer width="100%" height={300}>
                  <PieChart>
                    <Pie
                      data={expenses.byCategory.slice(0, 8).map((c: { category: string; amount: number }, i: number) => ({
                        name: c.category,
                        value: c.amount,
                        fill: [`#16466C`, `#F5A000`, `#10B981`, `#EF4444`, `#8B5CF6`, `#EC4899`, `#06B6D4`, `#84CC16`][i],
                      }))}
                      cx="50%"
                      cy="50%"
                      innerRadius={50}
                      outerRadius={100}
                      paddingAngle={2}
                      dataKey="value"
                      label={({ name, percent }: any) => percent > 0.05 ? `${name || ""} ${(percent * 100).toFixed(1)}%` : ""}
                    >
                      {expenses.byCategory.slice(0, 8).map((_: unknown, i: number) => (
                        <Cell key={i} fill={PIE_PALETTE[i % PIE_PALETTE.length]} />
                      ))}
                    </Pie>
                <Tooltip formatter={(value: any) => value !== undefined ? formatCurrency(value) : ""} />
                  </PieChart>
                </ResponsiveContainer>

                {/* Monthly Expense Trend */}
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart
                    data={expenses.monthly.slice(-12).map((m: { month: string; amount: number }) => ({
                      month: m.month,
                      amount: m.amount,
                    }))}
                  >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="month" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} tickFormatter={formatCurrency} />
                <Tooltip formatter={(value: any) => value !== undefined ? formatCurrency(value) : ""} />
                <Line
                  type="monotone"
                  dataKey="amount"
                  stroke={COLORS.expenses}
                  strokeWidth={2}
                  dot={{ fill: COLORS.expenses, strokeWidth: 2 }}
                  activeDot={{ r: 6 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      {/* Cash Flow Summary */}
      <Card className="border-t-4 border-t-[#1E293B]">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-slate-600" />
            Cash Flow & Key Metrics
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            <div className="p-4 bg-green-50 border border-green-100 rounded-xl">
              <div className="text-xs font-bold uppercase tracking-wider text-green-700">Total Inflow (Fees)</div>
              <div className="text-xl font-black text-green-900 mt-1">{formatCurrency(summary.cashFlow.totalInflow)}</div>
            </div>
            <div className="p-4 bg-red-50 border border-red-100 rounded-xl">
              <div className="text-xs font-bold uppercase tracking-wider text-red-700">Total Outflow (Expenses)</div>
              <div className="text-xl font-black text-red-900 mt-1">{formatCurrency(summary.cashFlow.totalOutflow)}</div>
            </div>
            <div className={`p-4 rounded-xl ${summary.cashFlow.netFlow >= 0 ? "bg-green-50 border-green-100" : "bg-red-50 border-red-100"}`}>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-700">Net Position</div>
              <div className={`text-xl font-black ${summary.cashFlow.netFlow >= 0 ? "text-green-900" : "text-red-900"} mt-1`}>
                {formatCurrency(summary.cashFlow.netFlow)}
              </div>
            </div>
            <div className="p-4 bg-blue-50 border border-blue-100 rounded-xl">
              <div className="text-xs font-bold uppercase tracking-wider text-blue-700">Fee Collection Rate</div>
              <div className="text-xl font-black text-blue-900 mt-1">{summary.keyMetrics.feeCollectionRate}%</div>
            </div>
            <div className="p-4 bg-amber-50 border border-amber-100 rounded-xl">
              <div className="text-xs font-bold uppercase tracking-wider text-amber-700">Outstanding Ratio</div>
              <div className="text-xl font-black text-amber-900 mt-1">{summary.keyMetrics.outstandingRatio}%</div>
            </div>
            <div className="p-4 bg-red-50 border border-red-100 rounded-xl">
              <div className="text-xs font-bold uppercase tracking-wider text-red-700">Overdue Ratio</div>
              <div className="text-xl font-black text-red-900 mt-1">{summary.keyMetrics.overdueRatio}%</div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Student Fee Directory */}
      <Card id="financial-student-directory" className="rounded-[6px]">
        <CardHeader className="pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Receipt className="w-4 h-4 text-slate-600" />
              Student Fee Directory - {activePuc} ({filteredDirectory.length})
            </CardTitle>
            {directoryFilter !== "ALL" && (
              <Button
                variant="outline"
                size="sm"
                className="rounded-[6px] h-7 text-xs"
                onClick={() => {
                  setDirPage(1);
                  setDirectoryFilter("ALL");
                }}
              >
                Filter: {directoryFilter.replace("_", " ")} ×
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(["1st PUC", "2nd PUC", "Combined"] as const).map((pucOpt) => (
              <button
                key={pucOpt}
                type="button"
                data-button-style="preserve"
                onClick={() => setActivePuc(pucOpt)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-[6px] cursor-pointer transition ${
                  activePuc === pucOpt
                    ? "bg-[#123B5A] text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {pucOpt === "Combined" ? "All" : pucOpt}
              </button>
            ))}
            <Button
              variant="outline"
              size="sm"
              className="rounded-[6px]"
              onClick={() => fetchDirectory(activePuc === "Combined" ? undefined : activePuc)}
              disabled={loadingDirectory}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingDirectory ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {directoryError ? (
            <div role="alert" className="rounded-[6px] border border-red-200 bg-red-50 p-4 text-xs text-red-800 flex items-center justify-between">
              <span>{directoryError}</span>
              <Button
                variant="outline"
                size="sm"
                className="rounded-[6px]"
                onClick={() => fetchDirectory(activePuc === "Combined" ? undefined : activePuc)}
              >
                Retry
              </Button>
            </div>
          ) : loadingDirectory ? (
            <div className="text-center py-8 text-slate-500">Loading directory...</div>
          ) : filteredDirectory.length === 0 ? (
            <div className="text-center py-8 text-slate-500">No students match the selected criteria for {activePuc}</div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-slate-600 uppercase text-xs border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2 text-left">Student</th>
                      <th className="px-3 py-2 text-left">Adm / Roll</th>
                      <th className="px-3 py-2 text-left">Class / Section</th>
                      <th className="px-3 py-2 text-right">Fee Demand</th>
                      <th className="px-3 py-2 text-right">Collected</th>
                      <th className="px-3 py-2 text-right">Outstanding</th>
                      <th className="px-3 py-2 text-right">Opening Bal.</th>
                      <th className="px-3 py-2 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredDirectory
                      .slice((dirPage - 1) * dirPageSize, dirPage * dirPageSize)
                      .map((student) => (
                        <tr
                          key={student.id}
                          tabIndex={0}
                          onClick={() => setSelectedStudent(student)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedStudent(student);
                            }
                          }}
                          className="cursor-pointer hover:bg-slate-50 focus-visible:outline-none focus-visible:bg-slate-100"
                          title="Click to view student invoices and opening balance details"
                        >
                          <td className="px-3 py-2">
                            <div className="font-medium text-[#123B5A]">{student.fullName}</div>
                            <div className="text-xs text-slate-500">{student.phone || "No phone"}</div>
                          </td>
                          <td className="px-3 py-2 text-slate-700 font-mono text-xs">
                            {student.admissionNumber} / {student.rollNumber}
                          </td>
                          <td className="px-3 py-2 text-xs text-slate-600">
                            {student.className} - {student.section}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-sm">{formatCurrency(student.totalFeeDemand)}</td>
                          <td className="px-3 py-2 text-right font-mono text-sm text-green-700">{formatCurrency(student.totalCollected)}</td>
                          <td className="px-3 py-2 text-right font-mono text-sm text-amber-700">{formatCurrency(student.totalOutstanding)}</td>
                          <td className="px-3 py-2 text-right font-mono text-sm text-purple-700">
                            {formatCurrency(student.openingBalance)}
                            {student.pendingOpeningBalance > 0 && (
                              <span className="text-[10px] text-amber-600 ml-1">({formatCurrency(student.pendingOpeningBalance)} pending)</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-center">
                            {student.totalOutstanding === 0 ? (
                              <Badge variant="success" className="text-[10px]">Paid</Badge>
                            ) : student.totalOutstanding > 0 && student.totalCollected > 0 ? (
                              <Badge variant="warning" className="text-[10px]">Partial</Badge>
                            ) : (
                              <Badge variant="destructive" className="text-[10px]">Unpaid</Badge>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              {filteredDirectory.length > dirPageSize && (
                <div className="flex items-center justify-center gap-2 mt-4">
                  <Button variant="outline" size="sm" onClick={() => setDirPage((p) => Math.max(1, p - 1))} disabled={dirPage === 1}>
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </Button>
                  <span className="text-sm font-medium text-slate-700">
                    Page {dirPage} of {Math.ceil(filteredDirectory.length / dirPageSize)}
                  </span>
                  <Button variant="outline" size="sm" onClick={() => setDirPage((p) => Math.min(Math.ceil(filteredDirectory.length / dirPageSize), p + 1))} disabled={dirPage >= Math.ceil(filteredDirectory.length / dirPageSize)}>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Modal
        isOpen={Boolean(selectedStudent)}
        onClose={() => setSelectedStudent(null)}
        title={selectedStudent ? `${selectedStudent.fullName} — Fee Breakdown` : "Student Fee Details"}
        maxWidth="2xl"
      >
        {selectedStudent && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-[6px] border border-slate-200 bg-slate-50 p-3">
              <div>
                <span className="text-slate-500 block">Adm / Roll</span>
                <span className="font-mono font-semibold text-slate-900">
                  {selectedStudent.admissionNumber} / {selectedStudent.rollNumber}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Fee Demand</span>
                <span className="font-semibold text-slate-900">{formatCurrency(selectedStudent.totalFeeDemand)}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Collected</span>
                <span className="font-semibold text-green-700">{formatCurrency(selectedStudent.totalCollected)}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Outstanding</span>
                <span className="font-semibold text-amber-700">{formatCurrency(selectedStudent.totalOutstanding)}</span>
              </div>
            </div>

            {Array.isArray(selectedStudent.invoices) && selectedStudent.invoices.length > 0 ? (
              <div className="overflow-x-auto border border-slate-200 rounded-[6px]">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-left">Invoice #</th>
                      <th className="px-3 py-2 text-left">Due Date</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2 text-right">Paid</th>
                      <th className="px-3 py-2 text-right">Outstanding</th>
                      <th className="px-3 py-2 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedStudent.invoices.map((inv: any) => (
                      <tr key={inv.id || inv.invoiceNumber}>
                        <td className="px-3 py-2 font-mono font-semibold text-[#123B5A]">{inv.invoiceNumber || "—"}</td>
                        <td className="px-3 py-2 text-slate-600">
                          {inv.dueDate ? new Date(inv.dueDate).toLocaleDateString("en-IN") : "—"}
                        </td>
                        <td className="px-3 py-2 text-right">{formatCurrency(Number(inv.totalAmount || 0))}</td>
                        <td className="px-3 py-2 text-right text-green-700">{formatCurrency(Number(inv.paidAmount || 0))}</td>
                        <td className="px-3 py-2 text-right text-amber-700">{formatCurrency(Number(inv.outstandingAmount || 0))}</td>
                        <td className="px-3 py-2 text-center">{inv.status || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-slate-500 rounded-[6px] border border-slate-200 p-3">
                No individual invoice line items attached to this directory summary.
              </p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  BarChart,
  Bar,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type PucSummary = {
  totalFeeDemand: number;
  totalCollected: number;
  totalOutstanding: number;
  totalOverdue: number;
};

type ExpenseChartsData = {
  byCategory: Array<{ category: string; amount: number }>;
  monthly: Array<{ month: string; amount: number }>;
};

const COLORS = {
  firstPuc: "#16466C",
  collected: "#16A34A",
  outstanding: "#F59E0B",
  overdue: "#EF4444",
  expenses: "#EF4444",
};

const PIE_PALETTE = ["#16466C", "#F5A000", "#10B981", "#EF4444", "#8B5CF6", "#EC4899", "#06B6D4", "#84CC16"];

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

export function FeeCharts({
  puc1,
  puc2,
  combined,
  activeSummary,
  activePuc,
}: {
  puc1: PucSummary;
  puc2: PucSummary;
  combined: PucSummary;
  activeSummary: PucSummary;
  activePuc: string;
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
            Fee Demand vs Collection by PUC
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={[
              { name: "1st PUC", demand: puc1.totalFeeDemand, collected: puc1.totalCollected, outstanding: puc1.totalOutstanding },
              { name: "2nd PUC", demand: puc2.totalFeeDemand, collected: puc2.totalCollected, outstanding: puc2.totalOutstanding },
              { name: "Combined", demand: combined.totalFeeDemand, collected: combined.totalCollected, outstanding: combined.totalOutstanding },
            ]}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="name" stroke="#64748B" fontSize={12} />
              <YAxis stroke="#64748B" fontSize={12} tickFormatter={formatCurrency} />
              <Tooltip formatter={(value: unknown) => value !== undefined ? formatCurrency(Number(value)) : ""} />
              <Bar dataKey="demand" name="Fee Demand" fill={COLORS.firstPuc} radius={[4, 4, 0, 0]} />
              <Bar dataKey="collected" name="Collected" fill={COLORS.collected} radius={[4, 4, 0, 0]} />
              <Bar dataKey="outstanding" name="Outstanding" fill={COLORS.outstanding} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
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
                label={({ name, percent }: { name?: string; percent?: number }) => `${name || ""} ${(((percent || 0) * 100).toFixed(1))}%`}
                labelLine={false}
              >
                <Cell fill={COLORS.collected} />
                <Cell fill={COLORS.outstanding} />
                <Cell fill={COLORS.overdue} />
              </Pie>
              <Tooltip formatter={(value: unknown) => value !== undefined ? formatCurrency(Number(value)) : ""} />
            </PieChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>
    </div>
  );
}

export function ExpenseCharts({ expenses }: { expenses: ExpenseChartsData }) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <ResponsiveContainer width="100%" height={300}>
        <PieChart>
          <Pie
            data={expenses.byCategory.slice(0, 8).map((category, index) => ({
              name: category.category,
              value: category.amount,
              fill: PIE_PALETTE[index],
            }))}
            cx="50%"
            cy="50%"
            innerRadius={50}
            outerRadius={100}
            paddingAngle={2}
            dataKey="value"
            label={({ name, percent }: { name?: string; percent?: number }) => (percent || 0) > 0.05 ? `${name || ""} ${(((percent || 0) * 100).toFixed(1))}%` : ""}
          >
            {expenses.byCategory.slice(0, 8).map((_, index) => (
              <Cell key={index} fill={PIE_PALETTE[index % PIE_PALETTE.length]} />
            ))}
          </Pie>
          <Tooltip formatter={(value: unknown) => value !== undefined ? formatCurrency(Number(value)) : ""} />
        </PieChart>
      </ResponsiveContainer>

      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={expenses.monthly.slice(-12).map((month) => ({ month: month.month, amount: month.amount }))}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
          <XAxis dataKey="month" stroke="#64748B" fontSize={11} />
          <YAxis stroke="#64748B" fontSize={11} tickFormatter={formatCurrency} />
          <Tooltip formatter={(value: unknown) => value !== undefined ? formatCurrency(Number(value)) : ""} />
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
  );
}

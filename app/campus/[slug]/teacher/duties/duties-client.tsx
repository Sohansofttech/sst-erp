"use client"

import * as React from "react"
import Link from "next/link"
import {
  Briefcase,
  Calendar,
  CalendarClock,
  CheckCircle2,
  MapPin,
  Shield,
  Clock,
} from "lucide-react"

import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  StatCard,
  StatusBadge,
} from "@/components/shared"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { getDutiesPageData } from "@/lib/services/teacher.service"
import type { CampusDuty } from "@/types/teacher"
import { useTeacherRole } from "../teacher-role-context"

export type DutiesInitialData = Awaited<ReturnType<typeof getDutiesPageData>>

function parseTimeRangeHours(schedule: string): number | null {
  const match = schedule.match(
    /(\d{1,2}):(\d{2})\s*(AM|PM)?\s*[–-]\s*(\d{1,2}):(\d{2})\s*(AM|PM)?/i
  )
  if (!match) return null
  const toMinutes = (hStr: string, mStr: string, meridiem?: string) => {
    let h = Number(hStr)
    const m = Number(mStr)
    if (meridiem) {
      const upper = meridiem.toUpperCase()
      if (upper === "PM" && h < 12) h += 12
      if (upper === "AM" && h === 12) h = 0
    }
    return h * 60 + m
  }
  const start = toMinutes(match[1], match[2], match[3] || match[6])
  const end = toMinutes(match[4], match[5], match[6] || match[3])
  if (end <= start) return null
  const days =
    /\b(mon|tue|wed|thu|fri|sat|sun)/gi.test(schedule)
      ? Math.max(1, schedule.match(/\b(mon|tue|wed|thu|fri|sat|sun)\b/gi)?.length ?? 1)
      : /\b(daily|mon–fri|weekdays)\b/i.test(schedule)
        ? 5
        : 1
  return ((end - start) / 60) * days
}

function computeSupervisionHoursLabel(duties: CampusDuty[]): string {
  const active = duties.filter((d) => d.status === "active")
  if (active.length === 0) return "0 hrs"
  let totalHours = 0
  for (const duty of active) {
    const explicit = duty.schedule.match(/(\d+(?:\.\d+)?)\s*(?:hr|hrs|hour|hours)\b/i)
    if (explicit) {
      totalHours += Number(explicit[1])
      continue
    }
    const rangeHours = parseTimeRangeHours(duty.schedule)
    totalHours += rangeHours ?? 1
  }
  const rounded = Math.round(totalHours * 10) / 10
  return `${rounded} hrs`
}

function CampusDutiesInner({
  initialData = null,
}: {
  initialData?: DutiesInitialData | null
}) {
  const { slug } = useTeacherRole()
  const [campusDuties, setCampusDuties] = React.useState<CampusDuty[]>(
    initialData?.campusDuties ?? []
  )
  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)

  const loadData = React.useCallback(() => {
    setLoading(true)
    setError(null)
    getDutiesPageData(slug)
      .then((res) => {
        setCampusDuties(res.campusDuties)
      })
      .catch((err) => {
        setError(
          err instanceof Error ? err.message : "Failed to load assigned Campus records."
        )
      })
      .finally(() => {
        setLoading(false)
      })
  }, [slug])

  React.useEffect(() => {
    if (initialData) return
    loadData()
  }, [loadData, initialData])

  if (loading) {
    return (
      <LoadingState
        title="Loading Campus roster"
        description="Fetching assigned campus supervision and standing responsibilities..."
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load Campus"
        description={error}
        onRetry={loadData}
      />
    )
  }

  const activeCampusCount = campusDuties.filter((d) => d.status === "active").length
  const completedTotal = campusDuties.filter((d) => d.status === "completed").length
  const supervisionHoursLabel = computeSupervisionHoursLabel(campusDuties)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campus"
        subtitle="Consolidated roster of institutional responsibilities, morning assembly supervision, disciplinary rounds, and student club coordination."
        action={
          <Button asChild variant="outline" className="w-full sm:w-auto rounded-xl border-[#E5E9EF] text-[#202936] hover:bg-[#EEF1F5]">
            <Link href={`/campus/${slug}/teacher/timetable`}>
              <Calendar className="mr-1.5 size-4 text-[#123B5A]" />
              View Timetable Schedule
            </Link>
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Active Duties"
          value={activeCampusCount}
          icon={<Shield />}
          tone="neutral"
          description="Weekly standing assignments"
        />
        <StatCard
          label="Completed Duties"
          value={completedTotal}
          icon={<CheckCircle2 />}
          tone="success"
          description="This academic term"
        />
        <StatCard
          label="Total Duty Assignments"
          value={campusDuties.length}
          icon={<Briefcase />}
          tone="primary"
          description="Institutional supervision"
        />
        <StatCard
          label="Supervision Time"
          value={supervisionHoursLabel}
          icon={<Clock />}
          tone="brand"
          description="Weekly allocated supervision"
        />
      </div>

      {/* Campus assignment cards */}
      <Card id="teacher-duties-list" className="bg-white rounded-2xl border-[#E5E9EF] shadow-xs">
        <CardHeader className="flex-col items-stretch gap-1 border-b border-[#E5E9EF] pb-4">
          <CardTitle className="text-lg font-bold text-[#202936]">
            Campus Supervision & Standing Assignments
          </CardTitle>
          <CardDescription className="text-[#788391]">
            Floor supervision, morning assembly monitoring, lab oversight, and student activity coordination.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          {campusDuties.length === 0 ? (
            <EmptyState
              title="No Campus responsibilities assigned"
              description="Standing campus supervision assignments will appear here."
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {campusDuties.map((duty) => (
                <div
                  key={duty.id}
                  className="flex flex-col justify-between rounded-xl border border-[#E5E9EF] bg-white p-4 shadow-xs"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <Badge
                        variant="outline"
                        className="rounded-full border-[#123B5A]/20 bg-[#123B5A]/10 text-[#123B5A] font-bold"
                      >
                        {duty.category}
                      </Badge>
                      <StatusBadge
                        status={
                          duty.status === "completed" ? "Approved" : "On-Duty"
                        }
                      />
                    </div>
                    <h3 className="font-semibold text-foreground">
                      {duty.title}
                    </h3>
                    <div className="space-y-1 text-xs text-muted-foreground">
                      <div className="flex items-center gap-1.5">
                        <CalendarClock className="size-3.5" />
                        <span>{duty.schedule}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <MapPin className="size-3.5" />
                        <span>{duty.location}</span>
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 border-t border-slate-100 pt-2 text-xs text-muted-foreground">
                    Assigned by: {duty.assignedBy}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export function CampusDutiesClient({
  initialData = null,
}: {
  initialData?: DutiesInitialData | null
}) {
  return <CampusDutiesInner initialData={initialData} />
}

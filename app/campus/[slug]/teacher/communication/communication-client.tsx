"use client"

import * as React from "react"
import Link from "next/link"
import { zodResolver } from "@hookform/resolvers/zod"
import { useForm, useWatch } from "react-hook-form"
import { z } from "zod"
import {
  Bell,
  CheckCheck,
  ExternalLink,
  Loader2,
  Megaphone,
  MessageSquare,
  Pin,
  RotateCcw,
  Send,
  ShieldCheck,
  Users,
} from "lucide-react"
import { toast } from "sonner"

import { cn } from "@/lib/utils"
import {
  EmptyState,
  ErrorState,
  FormField,
  LoadingState,
  PageHeader,
  StatCard,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/shared"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  getCommunicationPageData,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/services/teacher.service"
import { createAnnouncementAction } from "@/lib/services/teacher-actions"
import { unwrapTeacherAction } from "@/lib/services/teacher-action-client"
import type {
  Announcement,
  ClassAllocation,
  NotificationItem,
} from "@/types/teacher"
import { useTeacherRole } from "../teacher-role-context"

const announcementSchema = z.object({
  title: z
    .string()
    .trim()
    .min(5, "Announcement headline must be at least 5 characters."),
  audience: z.enum([
    "Class & Parents",
    "Department",
    "Class Teachers",
    "All Staff",
  ]),
  priority: z.enum(["normal", "important", "urgent"]),
  content: z
    .string()
    .trim()
    .min(12, "Provide clear announcement details (min 12 chars)."),
  isPinned: z.boolean(),
})

type AnnouncementFormValues = z.infer<typeof announcementSchema>

export type CommunicationInitialData = Awaited<
  ReturnType<typeof getCommunicationPageData>
>

export function TeacherCommunicationClient({
  initialData = null,
}: {
  initialData?: CommunicationInitialData | null
}) {
  const { slug, user, role } = useTeacherRole()
  const homeroomClass = user?.homeroomClass
  const canPublishAnnouncements = role === "hod" || role === "class_teacher"
  const [announcements, setAnnouncements] = React.useState<Announcement[]>(
    initialData?.announcements ?? []
  )
  const [notifications, setNotifications] = React.useState<NotificationItem[]>(
    initialData?.notifications ?? []
  )
  const [classes, setClasses] = React.useState<ClassAllocation[]>(
    initialData?.classes ?? []
  )
  const [selectedClasses, setSelectedClasses] = React.useState<string[]>(() => {
    if (initialData?.classes && initialData.classes.length > 0) {
      return [`${initialData.classes[0].className} - ${initialData.classes[0].section}`]
    }
    return user?.homeroomClass ? [user.homeroomClass] : []
  })
  const [categoryFilter, setCategoryFilter] = React.useState<string>("all")
  const [sending, setSending] = React.useState(false)
  const [markingNotifId, setMarkingNotifId] = React.useState<string | null>(null)
  const [markingAllRead, setMarkingAllRead] = React.useState(false)
  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)

  // Teacher Inquiries to Administration state
  const [teacherQueries, setTeacherQueries] = React.useState<any[]>([])
  const [loadingQueries, setLoadingQueries] = React.useState(false)
  const [submittingQuery, setSubmittingQuery] = React.useState(false)
  const [queryCategory, setQueryCategory] = React.useState("ACADEMIC")
  const [queryPriority, setQueryPriority] = React.useState("NORMAL")
  const [querySubject, setQuerySubject] = React.useState("")
  const [queryDescription, setQueryDescription] = React.useState("")

  const form = useForm<AnnouncementFormValues>({
    resolver: zodResolver(announcementSchema),
    defaultValues: {
      title: "",
      audience: "Class & Parents",
      priority: "normal",
      content: "",
      isPinned: false,
    },
  })

  const audienceVal = useWatch({ control: form.control, name: "audience" })
  const priorityVal = useWatch({ control: form.control, name: "priority" })
  const titleVal = useWatch({ control: form.control, name: "title" })
  const pinnedVal = useWatch({ control: form.control, name: "isPinned" })

  const fetchTeacherQueries = React.useCallback(async () => {
    try {
      setLoadingQueries(true)
      const res = await fetch("/api/teacher/queries")
      const json = await res.json()
      if (json.success && Array.isArray(json.data)) {
        setTeacherQueries(json.data)
      }
    } catch (err) {
      console.warn("Failed to load teacher queries:", err)
    } finally {
      setLoadingQueries(false)
    }
  }, [])

  const loadData = React.useCallback(() => {
    setLoading(true)
    setError(null)
    getCommunicationPageData(slug)
      .then(({ announcements: annRes, notifications: notifRes, classes: classRes }) => {
        setAnnouncements(annRes)
        setNotifications(notifRes)
        setClasses(classRes)
        if (classRes.length > 0) {
          setSelectedClasses([`${classRes[0].className} - ${classRes[0].section}`])
        } else if (homeroomClass) {
          setSelectedClasses([homeroomClass])
        }
      })
      .catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load communication hub."
        )
      })
      .finally(() => {
        setLoading(false)
      })
    fetchTeacherQueries()
  }, [slug, homeroomClass, fetchTeacherQueries])

  const handleQuerySubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!querySubject.trim() || !queryDescription.trim()) {
      toast.error("Please provide both subject and details.")
      return
    }
    try {
      setSubmittingQuery(true)
      const res = await fetch("/api/teacher/queries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: queryCategory,
          subject: querySubject.trim(),
          description: queryDescription.trim(),
          priority: queryPriority,
        }),
      })
      const json = await res.json()
      if (json.success) {
        toast.success("Query submitted to campus administration.")
        setQuerySubject("")
        setQueryDescription("")
        fetchTeacherQueries()
      } else {
        toast.error(json.error || "Failed to submit query.")
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to submit query.")
    } finally {
      setSubmittingQuery(false)
    }
  }

  React.useEffect(() => {
    fetchTeacherQueries()
    if (initialData) return
    let active = true
    getCommunicationPageData(slug)
      .then(({ announcements: annRes, notifications: notifRes, classes: classRes }) => {
        if (!active) return
        setAnnouncements(annRes)
        setNotifications(notifRes)
        setClasses(classRes)
        if (classRes.length > 0) {
          setSelectedClasses([`${classRes[0].className} - ${classRes[0].section}`])
        } else if (homeroomClass) {
          setSelectedClasses([homeroomClass])
        }
      })
      .catch((err) => {
        if (!active) return
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load communication hub."
        )
      })
      .finally(() => {
        if (!active) return
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [slug, homeroomClass, fetchTeacherQueries, initialData])

  const toggleClassTarget = (label: string) => {
    setSelectedClasses((prev) =>
      prev.includes(label) ? prev.filter((c) => c !== label) : [...prev, label]
    )
  }

  const handlePublish = form.handleSubmit(async (values) => {
    const needsClassTargets = values.audience === "Class & Parents"
    if (needsClassTargets && selectedClasses.length === 0) {
      toast.error("Select at least one target class section.")
      return
    }

    setSending(true)
    try {
      const created = unwrapTeacherAction(
        await createAnnouncementAction({
          title: values.title,
          content: values.content,
          audience: values.audience,
          targetClasses: needsClassTargets ? selectedClasses : undefined,
          priority: values.priority,
          isPinned: values.isPinned,
        })
      )
      setAnnouncements((prev) => [created, ...prev])
      form.reset({
        title: "",
        audience: "Class & Parents",
        priority: "normal",
        content: "",
        isPinned: false,
      })
      toast.success("Academic announcement published & delivery log recorded.")
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Unable to publish announcement."
      )
    } finally {
      setSending(false)
    }
  })

  const handleMarkRead = async (id: string) => {
    if (markingNotifId === id) return
    setMarkingNotifId(id)
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
    )
    try {
      await markNotificationRead(id)
    } catch {
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: false } : n))
      )
      toast.error("Could not update notification.")
    } finally {
      setMarkingNotifId(null)
    }
  }

  const handleMarkAllRead = async () => {
    if (markingAllRead) return
    setMarkingAllRead(true)
    const prevSnapshot = notifications
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })))
    try {
      await markAllNotificationsRead()
      toast.success("All notifications marked as read.")
    } catch {
      setNotifications(prevSnapshot)
      toast.error("Could not clear notifications.")
    } finally {
      setMarkingAllRead(false)
    }
  }

  if (loading) {
    return (
      <LoadingState
        title="Loading communication & notifications"
        description="Fetching published academic circulars and alert feeds..."
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load communication hub"
        description={error}
        onRetry={loadData}
      />
    )
  }

  const unreadCount = notifications.filter((n) => !n.isRead).length
  const pinnedCount = announcements.filter((a) => a.isPinned).length
  const needsSections = audienceVal === "Class & Parents"

  const previewRecipientCount = needsSections
    ? classes
        .filter((c) => selectedClasses.includes(`${c.className} - ${c.section}`))
        .reduce((sum, c) => sum + c.studentCount, 0)
    : audienceVal === "Department"
      ? 4
      : audienceVal === "Class Teachers"
        ? 12
        : 42

  const filteredNotifications =
    categoryFilter === "all"
      ? notifications
      : notifications.filter((n) => n.category === categoryFilter)

  const [activeCommTab, setActiveCommTab] = React.useState<"announcements" | "notifications" | "inquiries">("announcements")

  return (
    <div className="space-y-6">
      <PageHeader
        title="Communication & Notification Center"
        subtitle="Broadcast section-scoped academic announcements with masked delivery logs and monitor real-time institutional alerts."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Published Broadcasts"
          value={announcements.length}
          icon={<Megaphone />}
          tone="neutral"
          description={`${pinnedCount} pinned circular(s)`}
          active={activeCommTab === "announcements"}
          onClick={() => setActiveCommTab("announcements")}
        />
        <StatCard
          label="Unread Notifications"
          value={unreadCount}
          icon={<Bell />}
          tone={unreadCount > 0 ? "warning" : "neutral"}
          description="Timetable, Leave & Assessment alerts"
          active={activeCommTab === "notifications"}
          onClick={() => setActiveCommTab("notifications")}
        />
        <StatCard
          label="Assigned Sections"
          value={classes.length}
          icon={<Users />}
          tone="neutral"
          description="Eligible announcement cohorts"
          onClick={() => setActiveCommTab("announcements")}
        />
        <StatCard
          label="Contact Privacy"
          value="Masked"
          icon={<ShieldCheck />}
          tone="success"
          description="Zero personal numbers exposed"
        />
      </div>

      <Tabs
        value={activeCommTab}
        onValueChange={(v) =>
          setActiveCommTab(
            v === "notifications"
              ? "notifications"
              : v === "inquiries"
                ? "inquiries"
                : "announcements"
          )
        }
        className="space-y-4"
      >
        <TabsList>
          <TabsTrigger
            value="announcements"
            icon={<Megaphone />}
            count={announcements.length}
          >
            Academic Announcements
          </TabsTrigger>
          <TabsTrigger
            value="notifications"
            icon={<Bell />}
            count={unreadCount}
            countLabel="unread"
          >
            Notification Center
          </TabsTrigger>
          <TabsTrigger
            value="inquiries"
            icon={<MessageSquare />}
            count={teacherQueries.length}
          >
            Admin Inquiries & Queries
          </TabsTrigger>
        </TabsList>

        <TabsContent value="announcements" className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-12 items-start">
            {/* Compose Announcement (HoD Only) */}
            {canPublishAnnouncements ? (
              <Card className="lg:col-span-6 py-0 gap-0">
              <CardHeader>
                <div>
                  <CardTitle>Publish Academic Announcement</CardTitle>
                  <CardDescription>
                    Target specific class sections or department cohorts via official campus channels.
                  </CardDescription>
                </div>
              </CardHeader>
              <form onSubmit={handlePublish} noValidate>
                <CardContent className="space-y-5">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <FormField
                      label="Headline"
                      htmlFor="ann-title"
                      required
                      error={form.formState.errors.title?.message}
                      className="md:col-span-2"
                    >
                      <Input
                        id="ann-title"
                        placeholder="e.g. Lab Journal Submission Deadline Extended"
                        aria-invalid={Boolean(form.formState.errors.title)}
                        {...form.register("title")}
                      />
                    </FormField>

                    <FormField
                      label="Target Audience"
                      htmlFor="ann-audience"
                      required
                    >
                      <Select
                        value={audienceVal}
                        onValueChange={(val) =>
                          form.setValue(
                            "audience",
                            val as AnnouncementFormValues["audience"]
                          )
                        }
                      >
                        <SelectTrigger id="ann-audience">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Class & Parents">
                            Class &amp; Parents
                          </SelectItem>
                          <SelectItem value="Department">
                            HoD &amp; Department Staff
                          </SelectItem>
                          {role === "hod" && (
                            <>
                              <SelectItem value="Class Teachers">
                                Class Teachers
                              </SelectItem>
                              <SelectItem value="All Staff">All Staff</SelectItem>
                            </>
                          )}
                        </SelectContent>
                      </Select>
                    </FormField>

                    <FormField
                      label="Priority"
                      htmlFor="ann-priority"
                      required
                    >
                      <Select
                        value={priorityVal}
                        onValueChange={(val) =>
                          form.setValue(
                            "priority",
                            val as AnnouncementFormValues["priority"]
                          )
                        }
                      >
                        <SelectTrigger id="ann-priority">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="normal">Normal</SelectItem>
                          <SelectItem value="important">Important</SelectItem>
                          <SelectItem value="urgent">Urgent</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormField>

                    {needsSections && (
                      <div className="md:col-span-2 space-y-2 rounded-xl border border-border bg-muted/40 p-3.5">
                        <Label required>Target Assigned Sections</Label>
                        <div className="flex flex-wrap gap-3 pt-1">
                          {classes.map((cls) => {
                            const label = `${cls.className} - ${cls.section}`
                            const checked = selectedClasses.includes(label)
                            return (
                              <label
                                key={cls.id}
                                className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/50"
                              >
                                <Checkbox
                                  checked={checked}
                                  onCheckedChange={() => toggleClassTarget(label)}
                                />
                                <span>
                                  {label} ({cls.studentCount})
                                </span>
                              </label>
                            )
                          })}
                        </div>
                      </div>
                    )}

                    <FormField
                      label="Message Body"
                      htmlFor="ann-content"
                      required
                      error={form.formState.errors.content?.message}
                      helperText="Include syllabus reminders, exam instructions, or PTI timings."
                      className="md:col-span-2"
                    >
                      <Textarea
                        id="ann-content"
                        rows={4}
                        placeholder="Write syllabus reminders, exam instructions, or PTI timings..."
                        aria-invalid={Boolean(form.formState.errors.content)}
                        {...form.register("content")}
                      />
                    </FormField>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-foreground">
                    <Checkbox
                      checked={pinnedVal}
                      onCheckedChange={(checked) =>
                        form.setValue("isPinned", Boolean(checked))
                      }
                    />
                    <span>Pin notice to top of student &amp; parent feed</span>
                  </label>

                  {/* Delivery Log Preview (Privacy-Safe) */}
                  <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2 font-bold text-foreground">
                      <span>Delivery Log Preview</span>
                      <Badge variant="brand">
                        Portal &amp; Digest Gateway
                      </Badge>
                    </div>
                    <div className="mt-2 space-y-1 text-muted-foreground">
                      <div>
                        Headline:{" "}
                        <strong className="text-foreground">
                          {titleVal?.trim() || "Untitled Academic Circular"}
                        </strong>
                      </div>
                      <div>
                        Estimated Cohort Reach:{" "}
                        <strong className="text-foreground">
                          {previewRecipientCount} recipient(s)
                        </strong>{" "}
                        ({audienceVal})
                      </div>
                      <div className="flex items-center gap-1.5 pt-0.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                        <ShieldCheck className="size-3.5 shrink-0" />
                        <span>
                          Phone numbers &amp; personal emails remain masked by ERP
                          notification gateway.
                        </span>
                      </div>
                    </div>
                  </div>
                </CardContent>

                <CardFooter className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full sm:w-auto"
                    disabled={sending}
                    onClick={() => {
                      form.reset({
                        title: "",
                        audience: "Class & Parents",
                        priority: "normal",
                        content: "",
                        isPinned: false,
                      })
                      setSelectedClasses([])
                    }}
                  >
                    <RotateCcw className="size-4" />
                    Reset
                  </Button>
                  <Button
                    type="submit"
                    className="w-full sm:w-auto"
                    disabled={sending}
                  >
                    <Send className={cn("size-4", sending && "hidden")} />
                    {sending && <Loader2 className="size-4 animate-spin" />}
                    {sending ? "Broadcasting..." : "Publish Announcement"}
                  </Button>
                </CardFooter>
              </form>
            </Card>
            ) : (
              <Card className="lg:col-span-4 py-0 gap-0">
                <CardHeader>
                  <div>
                    <CardTitle>Announcements Inbox</CardTitle>
                    <CardDescription>
                      Campus &amp; departmental announcements are published by HoD / Administration.
                    </CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-xs text-[#64748B]">
                  <p>
                    As a <strong className="text-[#123B5A]">Subject Teacher</strong>, you receive all official circulars in this feed and in your Notification Center.
                  </p>
                </CardContent>
              </Card>
            )}

            {/* Announcements Feed & Delivery Audit */}
            <Card className={cn("py-0 gap-0", canPublishAnnouncements ? "lg:col-span-6" : "lg:col-span-8")}>
              <CardHeader>
                <div>
                  <CardTitle>
                    Recent Academic Circulars &amp; Delivery Logs
                  </CardTitle>
                  <CardDescription>
                    Aggregate delivery confirmation across portal banners and parent app notifications.
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {announcements.length === 0 ? (
                  <EmptyState
                    compact
                    icon={<Megaphone />}
                    title="No announcements published"
                    description="Create an academic circular using the composer."
                  />
                ) : (
                  announcements.map((ann) => (
                    <div
                      key={ann.id}
                      className="rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/40"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {ann.isPinned && (
                            <Badge variant="warning">
                              <Pin className="mr-1 size-3" />
                              Pinned
                            </Badge>
                          )}
                          <Badge variant="neutral">{ann.audience}</Badge>
                          {ann.targetClasses?.map((cls) => (
                            <Badge key={cls} variant="brand">
                              {cls}
                            </Badge>
                          ))}
                          <Badge
                            variant={
                              ann.priority === "urgent"
                                ? "error"
                                : ann.priority === "important"
                                  ? "warning"
                                  : "neutral"
                            }
                            className="capitalize"
                          >
                            {ann.priority}
                          </Badge>
                        </div>
                        <StatusBadge status="Published" />
                      </div>

                      <h3 className="mt-2.5 font-bold text-foreground">
                        {ann.title}
                      </h3>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {ann.content}
                      </p>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5 text-xs text-muted-foreground">
                        <span>
                          By {ann.authorName} ({ann.authorRole}) •{" "}
                          {ann.publishedAt}
                        </span>
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          Delivered via Portal Feed (Contact Info Protected)
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="notifications" className="space-y-4">
          <Card className="py-0 gap-0">
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Notification Center</CardTitle>
                <CardDescription>
                  Timetable updates, student leave escalations, IA deadlines, and academic announcements.
                </CardDescription>
              </div>
              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto">
                <Select
                  value={categoryFilter}
                  onValueChange={setCategoryFilter}
                >
                  <SelectTrigger
                    className="w-full sm:w-44"
                    aria-label="Filter notifications"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Categories</SelectItem>
                    <SelectItem value="timetable">Timetable Changes</SelectItem>
                    <SelectItem value="leave">Leave Approvals</SelectItem>
                    <SelectItem value="assessment">
                      Assessment Deadlines
                    </SelectItem>
                    <SelectItem value="attendance">Attendance</SelectItem>
                    <SelectItem value="duty">Duties</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={unreadCount === 0 || markingAllRead}
                  onClick={handleMarkAllRead}
                  className="w-full sm:w-auto"
                >
                  {markingAllRead ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <CheckCheck className="size-4" />
                  )}
                  {markingAllRead ? "Updating..." : "Mark All Read"}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {filteredNotifications.length === 0 ? (
                <EmptyState
                  compact
                  icon={<Bell />}
                  title="No notifications in this category"
                  description="Switch category filter to view other alerts."
                  actionLabel={categoryFilter !== "all" ? "Show All Categories" : undefined}
                  onAction={categoryFilter !== "all" ? () => setCategoryFilter("all") : undefined}
                />
              ) : (
                filteredNotifications.map((notif) => {
                  const targetHref = notif.actionHref
                    ? notif.actionHref.replace("/demo-school/", `/${slug}/`)
                    : undefined
                  return (
                    <div
                      key={notif.id}
                      className={cn(
                        "flex flex-col justify-between gap-3 rounded-xl border p-4 sm:flex-row sm:items-center transition-all",
                        notif.isRead
                          ? "border-border bg-card"
                          : "border-amber-300/60 bg-amber-50/40 shadow-xs dark:border-amber-500/30 dark:bg-amber-500/10"
                      )}
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {!notif.isRead && (
                            <span
                              className="size-2 rounded-full bg-primary"
                              aria-label="Unread"
                            />
                          )}
                          <span className="font-bold text-foreground">
                            {notif.title}
                          </span>
                          <Badge variant="neutral" className="capitalize">
                            {notif.category}
                          </Badge>
                        </div>
                        <p className="text-sm text-muted-foreground">
                          {notif.message}
                        </p>
                        <div className="text-xs text-muted-foreground">
                          {notif.createdAt.replace("T", " ").slice(0, 16)}
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row shrink-0 items-stretch sm:items-center gap-2 w-full sm:w-auto">
                        {!notif.isRead && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={markingNotifId === notif.id}
                            onClick={() => handleMarkRead(notif.id)}
                            className="w-full sm:w-auto"
                          >
                            {markingNotifId === notif.id ? (
                              <>
                                <Loader2 className="size-3.5 animate-spin" />
                                Marking...
                              </>
                            ) : (
                              "Mark Read"
                            )}
                          </Button>
                        )}
                        {targetHref && (
                          <Button asChild size="sm" variant="secondary" className="w-full sm:w-auto">
                            <Link href={targetHref} prefetch={false}>
                              Open
                              <ExternalLink className="size-3.5" />
                            </Link>
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 3: Admin Inquiries & Queries */}
        <TabsContent value="inquiries" className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-12 items-start">
            {/* Submit Query Form */}
            <Card className="lg:col-span-6 py-0 gap-0">
              <CardHeader>
                <div>
                  <CardTitle>Submit Inquiry to Administration</CardTitle>
                  <CardDescription>
                    Submit official departmental, academic, leave, or facility inquiries to institution admins.
                  </CardDescription>
                </div>
              </CardHeader>
              <form onSubmit={handleQuerySubmit}>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <FormField
                      label="Subject / Headline"
                      htmlFor="query-title"
                      required
                      className="md:col-span-2"
                    >
                      <Input
                        id="query-title"
                        placeholder="e.g. Request for Lab 3 Equipment Maintenance"
                        value={querySubject}
                        onChange={(e) => setQuerySubject(e.target.value)}
                        required
                      />
                    </FormField>

                    <FormField
                      label="Category"
                      htmlFor="query-cat"
                      required
                    >
                      <Select value={queryCategory} onValueChange={(val) => setQueryCategory(val)}>
                        <SelectTrigger id="query-cat">
                          <SelectValue placeholder="Category" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ACADEMIC">Academic / Syllabus</SelectItem>
                          <SelectItem value="DEPARTMENTAL">Departmental Affairs</SelectItem>
                          <SelectItem value="EXAMINATION">Exam Duty / Evaluation</SelectItem>
                          <SelectItem value="LEAVE">Leave &amp; Attendance</SelectItem>
                          <SelectItem value="INFRASTRUCTURE">Campus Infrastructure</SelectItem>
                          <SelectItem value="GENERAL">General Inquiries</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormField>

                    <FormField
                      label="Priority"
                      htmlFor="query-priority"
                      required
                    >
                      <Select value={queryPriority} onValueChange={(val) => setQueryPriority(val)}>
                        <SelectTrigger id="query-priority">
                          <SelectValue placeholder="Priority" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="NORMAL">Normal</SelectItem>
                          <SelectItem value="URGENT">Urgent</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormField>

                    <FormField
                      label="Detailed Description / Inquiry Notes"
                      htmlFor="query-desc"
                      required
                      className="md:col-span-2"
                    >
                      <Textarea
                        id="query-desc"
                        rows={4}
                        value={queryDescription}
                        onChange={(e) => setQueryDescription(e.target.value)}
                        placeholder="Detail the complete context, room number, course code, or dates required for administration action..."
                        className="leading-relaxed"
                        required
                      />
                    </FormField>
                  </div>
                </CardContent>

                <CardFooter className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full sm:w-auto"
                    disabled={submittingQuery}
                    onClick={() => {
                      setQuerySubject("")
                      setQueryDescription("")
                      setQueryCategory("ACADEMIC")
                      setQueryPriority("NORMAL")
                    }}
                  >
                    <RotateCcw className="size-4" />
                    Reset
                  </Button>
                  <Button
                    type="submit"
                    variant="secondary"
                    disabled={submittingQuery || !querySubject.trim() || !queryDescription.trim()}
                    className="w-full sm:w-auto"
                  >
                    <Send className="size-4" />
                    {submittingQuery ? "Submitting Inquiry..." : "Submit to Administration"}
                  </Button>
                </CardFooter>
              </form>
            </Card>

            {/* Queries & Responses List */}
            <Card className="lg:col-span-6 py-0 gap-0">
              <CardHeader>
                <div>
                  <CardTitle>
                    Inquiry History &amp; Adjudication Status
                  </CardTitle>
                  <CardDescription>
                    Real-time responses and administrative remarks from campus leadership.
                  </CardDescription>
                </div>
                <Badge variant="neutral">
                  {teacherQueries.length} Total
                </Badge>
              </CardHeader>
              <CardContent className="space-y-3">
                {loadingQueries ? (
                  <LoadingState compact title="Loading inquiries..." rows={2} />
                ) : teacherQueries.length === 0 ? (
                  <EmptyState
                    compact
                    icon={<MessageSquare />}
                    title="No inquiries submitted"
                    description="You have not submitted any administrative inquiries or assistance requests yet."
                  />
                ) : (
                  teacherQueries.map((q) => (
                    <div
                      key={q.id}
                      className="rounded-xl border border-border bg-card p-4 space-y-2 transition hover:border-primary/40"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-bold text-foreground">{q.subject}</h4>
                            <Badge
                              variant={
                                q.status === "RESOLVED"
                                  ? "success"
                                  : q.status === "REJECTED"
                                    ? "error"
                                    : q.status === "IN_PROGRESS"
                                      ? "brand"
                                      : "warning"
                              }
                              className="text-[10px] uppercase tracking-wider"
                            >
                              {q.status.replace("_", " ")}
                            </Badge>
                          </div>
                          <span className="text-[11px] text-muted-foreground uppercase tracking-wider font-semibold block mt-0.5">
                            {q.category} &bull; {new Date(q.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                      </div>

                      <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap">
                        {q.description}
                      </p>

                      {q.adminRemarks ? (
                        <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-xs text-emerald-950 dark:bg-emerald-500/10 dark:border-emerald-500/30 dark:text-emerald-200 mt-2 space-y-1">
                          <span className="font-semibold block text-[11px] text-emerald-800 dark:text-emerald-300">
                            Administrator Response:
                          </span>
                          <p className="leading-relaxed">{q.adminRemarks}</p>
                          {q.reviewedByName && (
                            <span className="text-[10px] text-emerald-700 dark:text-emerald-400 block font-medium">
                              Reviewed by: {q.reviewedByName}
                            </span>
                          )}
                        </div>
                      ) : (
                        <p className="text-[11px] text-muted-foreground italic mt-1">
                          Awaiting administrative review.
                        </p>
                      )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}

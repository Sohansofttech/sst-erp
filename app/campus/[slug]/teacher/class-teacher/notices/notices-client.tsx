"use client"

import * as React from "react"
import Link from "next/link"
import {
  ArrowLeft,
  Megaphone,
  RotateCcw,
  Send,
  History,
  ShieldCheck,
} from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"

import {
  EmptyState,
  FormField,
  PageHeader,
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
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { createAnnouncement, getClassTeacherNoticesPageData } from "@/lib/services/teacher.service"
import { useTeacherRole } from "../../teacher-role-context"

interface SentNotice {
  id: string
  title: string
  content: string
  priority: "normal" | "important" | "urgent"
  sentAt: string
  recipientCount: number
  isSample?: boolean
}

export type ParentNoticesInitialData = Awaited<
  ReturnType<typeof getClassTeacherNoticesPageData>
>

export function ParentNoticesClient({
  initialData = null,
}: {
  initialData?: ParentNoticesInitialData | null
}) {
  const { slug, user } = useTeacherRole()
  const homeroomName = user?.homeroomClass || "Assigned Homeroom"
  const [title, setTitle] = React.useState("")
  const [priority, setPriority] = React.useState<"normal" | "important" | "urgent">("important")
  const [content, setContent] = React.useState("")
  const [isSending, setIsSending] = React.useState(false)
  const initialCount = initialData ? initialData.roster.length : null
  const [recipientCount, setRecipientCount] = React.useState<number | null>(initialCount)
  const [sentHistory, setSentHistory] = React.useState<SentNotice[]>(() => {
    if (!initialData || initialData.announcements.length === 0) return []
    const count = initialData.roster.length
    return initialData.announcements.slice(0, 5).map((a) => ({
      id: a.id,
      title: a.title,
      content: a.content,
      priority: a.priority,
      sentAt: a.publishedAt ? a.publishedAt.replace("T", " ").slice(0, 16) : new Date().toISOString().slice(0, 10),
      recipientCount: count,
    }))
  })
  const [loading, setLoading] = React.useState(!initialData)

  React.useEffect(() => {
    if (initialData) return
    let isMounted = true
    async function loadInitialData() {
      try {
        const { roster, announcements } = await getClassTeacherNoticesPageData(slug)

        if (!isMounted) return

        const count = roster.length
        setRecipientCount(count)

        if (announcements.length > 0) {
          const mapped: SentNotice[] = announcements.slice(0, 5).map((a) => ({
            id: a.id,
            title: a.title,
            content: a.content,
            priority: a.priority,
            sentAt: a.publishedAt ? a.publishedAt.replace("T", " ").slice(0, 16) : new Date().toISOString().slice(0, 10),
            recipientCount: count,
          }))
          setSentHistory(mapped)
        } else {
          setSentHistory([])
        }
      } catch (err) {
        console.warn("Failed to load initial notice data:", err)
      } finally {
        if (isMounted) setLoading(false)
      }
    }
    loadInitialData()
    return () => {
      isMounted = false
    }
  }, [homeroomName, slug, initialData])

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !content.trim()) {
      toast.error("Please provide both subject and notice content.")
      return
    }

    setIsSending(true)
    try {
      await createAnnouncement({
        title: title.trim(),
        content: content.trim(),
        audience: "Class & Parents",
        targetClasses: [homeroomName],
        priority,
        isPinned: priority === "urgent",
      })

      const count = recipientCount ?? 0
      const newNotice: SentNotice = {
        id: `sn-${Date.now()}`,
        title: title.trim(),
        content: content.trim(),
        priority,
        sentAt: new Date().toISOString().replace("T", " ").slice(0, 16),
        recipientCount: count,
      }

      setSentHistory((prev) => [newNotice, ...prev.filter((p) => !p.isSample)])
      setTitle("")
      setContent("")
      toast.success(
        count > 0
          ? `Notice queued and dispatched to ${count} registered parent accounts of ${homeroomName}.`
          : `Notice broadcast queued for ${homeroomName}.`
      )
    } catch (err: any) {
      toast.error(err?.message || "Failed to broadcast notice.")
    } finally {
      setIsSending(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Parent Notices Broadcast"
        subtitle={`Send direct institutional notices to all verified parents of ${homeroomName}. Messages are delivered to the Parent Portal with contact privacy protection.`}
        action={
          <Button asChild variant="outline" className="w-full sm:w-auto rounded-xl border-[#E5E9EF] text-[#202936] hover:bg-[#EEF1F5]">
            <Link href={`/campus/${slug}/teacher/class-teacher`}>
              <ArrowLeft className="mr-1.5 size-4 text-[#123B5A]" />
              Section Dashboard
            </Link>
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Broadcast Form */}
        <div className="lg:col-span-6">
          <Card className="py-0 gap-0">
            <CardHeader>
              <div>
                <CardTitle>Compose Parent Notice</CardTitle>
                <CardDescription>
                  Target audience: {recipientCount !== null ? `${recipientCount} registered student parents` : "Registered student parents"} of {homeroomName} (Homeroom).
                </CardDescription>
              </div>
            </CardHeader>
            <form onSubmit={handleBroadcast}>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <FormField
                    label="Subject Line"
                    htmlFor="ct-notice-title"
                    required
                  >
                    <Input
                      id="ct-notice-title"
                      placeholder="e.g., Attendance Shortage Notice"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      required
                    />
                  </FormField>

                  <FormField
                    label="Priority"
                    htmlFor="ct-notice-priority"
                    required
                  >
                    <Select
                      value={priority}
                      onValueChange={(val: any) => setPriority(val)}
                    >
                      <SelectTrigger id="ct-notice-priority">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="normal">Normal Information</SelectItem>
                        <SelectItem value="important">Important Advisory</SelectItem>
                        <SelectItem value="urgent">Urgent Action Required</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>

                  <FormField
                    label="Notice Content"
                    htmlFor="ct-notice-content"
                    required
                    helperText="Parent phone numbers and personal emails remain protected."
                    className="md:col-span-2"
                  >
                    <Textarea
                      id="ct-notice-content"
                      rows={5}
                      placeholder="Enter the official notification message for parents..."
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      required
                    />
                  </FormField>
                </div>

                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <ShieldCheck className="size-4 text-emerald-600 shrink-0" />
                  <span>Parent phone numbers protected by ERP notification gateway</span>
                </div>
              </CardContent>

              <CardFooter className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-between">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSending}
                  className="w-full sm:w-auto"
                  onClick={() => {
                    setTitle("")
                    setContent("")
                    setPriority("important")
                  }}
                >
                  <RotateCcw className="size-4" />
                  Reset
                </Button>
                <Button
                  type="submit"
                  disabled={isSending}
                  className="w-full sm:w-auto"
                >
                  <Send className="size-4" />
                  {isSending
                    ? "Broadcasting..."
                    : `Broadcast to ${recipientCount !== null ? `${recipientCount} Parents` : "Parents"}`}
                </Button>
              </CardFooter>
            </form>
          </Card>
        </div>

        {/* Sent History */}
        <div className="lg:col-span-6">
          <Card className="py-0 gap-0">
            <CardHeader>
              <div>
                <div className="flex items-center gap-2">
                  <History className="size-4 text-foreground" />
                  <CardTitle>Sent Notices Log</CardTitle>
                </div>
                <CardDescription>
                  Recent broadcasts sent to {homeroomName}.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {sentHistory.length === 0 ? (
                <EmptyState
                  compact
                  icon={<Megaphone />}
                  title="No parent notices sent yet"
                  description="Broadcasted circulars to homeroom parents will appear here."
                />
              ) : (
                sentHistory.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-foreground line-clamp-1">
                        {item.title}
                      </p>
                      <Badge
                        variant={
                          item.priority === "urgent"
                            ? "error"
                            : item.priority === "important"
                              ? "warning"
                              : "neutral"
                        }
                        size="sm"
                      >
                        {item.priority}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground line-clamp-2">
                      {item.content}
                    </p>
                    <div className="flex items-center justify-between pt-1 text-[11px] text-muted-foreground">
                      <span>{item.sentAt}</span>
                      <span className="font-semibold text-foreground">{item.recipientCount} Parents</span>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

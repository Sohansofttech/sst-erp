"use client"

import * as React from "react"
import { Activity, ChevronDown, ChevronUp, Clock, UserRound } from "lucide-react"
import type { TeacherActivityEvent } from "@/types/teacher"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

export function TeacherActivityLog({
  events,
  title = "Activity Log",
  initialLimit = 5,
}: {
  events: TeacherActivityEvent[]
  title?: string
  initialLimit?: number
}) {
  const [expanded, setExpanded] = React.useState(false)
  const visibleEvents = expanded ? events : events.slice(0, initialLimit)
  const remainingCount = Math.max(0, events.length - initialLimit)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Activity className="size-4" />{title}</CardTitle>
        <CardDescription>Recorded changes and workflow actions for the records available in this workspace.</CardDescription>
      </CardHeader>
      <CardContent>
        {events.length === 0 ? <p className="text-sm text-muted-foreground">No activity has been recorded for these records yet.</p> : (
          <div className="space-y-3">
            <ol className="space-y-3">
              {visibleEvents.map((event) => (
                <li key={event.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{event.action.replaceAll("_", " ").toLowerCase()}</p>
                    <time className="inline-flex items-center gap-1 text-xs text-muted-foreground" dateTime={event.occurredAt}><Clock className="size-3.5" />{new Date(event.occurredAt).toLocaleString()}</time>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{event.relatedRecord}{event.summary ? ` · ${event.summary}` : ""}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground"><UserRound className="size-3.5" />{event.actorName}{event.className ? ` · ${event.className}${event.section ? `-${event.section}` : ""}` : ""}{event.subjectName ? ` · ${event.subjectName}` : ""}</p>
                </li>
              ))}
            </ol>
            {remainingCount > 0 && (
              <div className="flex justify-center pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setExpanded((prev) => !prev)}
                  className="rounded-xl text-xs font-semibold"
                >
                  {expanded ? (
                    <>
                      <ChevronUp className="mr-1.5 size-3.5" />
                      Show Less
                    </>
                  ) : (
                    <>
                      <ChevronDown className="mr-1.5 size-3.5" />
                      View More ({remainingCount} more)
                    </>
                  )}
                </Button>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

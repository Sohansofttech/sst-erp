"use client"

import { Activity, Clock, UserRound } from "lucide-react"
import type { TeacherActivityEvent } from "@/types/teacher"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

export function TeacherActivityLog({ events, title = "Activity Log" }: { events: TeacherActivityEvent[]; title?: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Activity className="size-4" />{title}</CardTitle>
        <CardDescription>Recorded changes and workflow actions for the records available in this workspace.</CardDescription>
      </CardHeader>
      <CardContent>
        {events.length === 0 ? <p className="text-sm text-muted-foreground">No activity has been recorded for these records yet.</p> : (
          <ol className="space-y-3">
            {events.map((event) => (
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
        )}
      </CardContent>
    </Card>
  )
}

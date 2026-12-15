"use client"

import * as React from "react"
import { Building2, KeyRound, ShieldCheck, UserRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { PageHeader } from "@/components/shared"
import { ChangePasswordModal } from "@/components/shared/ChangePasswordModal"
import { TEACHER_ROLE_CONFIGS } from "@/lib/auth/roles"
import { useTeacherRole } from "../teacher-role-context"

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-xs font-medium text-[#788391]">{label}</dt>
      <dd className="break-words text-sm font-semibold text-[#202936]">{value}</dd>
    </div>
  )
}

export function TeacherSettingsClient() {
  const { academicYear, availableRoles, institutionName, role, user } = useTeacherRole()
  const [passwordModalOpen, setPasswordModalOpen] = React.useState(false)

  const workspaceNames = availableRoles
    .map((availableRole) => TEACHER_ROLE_CONFIGS[availableRole].label)
    .join(", ")

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        subtitle="Review your teacher account and manage supported security settings."
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#123B5A]/8 text-[#123B5A]">
                <UserRound className="size-5" />
              </span>
              <div>
                <CardTitle>Account</CardTitle>
                <CardDescription>Account details for your authenticated teacher session.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
              <Detail label="Full name" value={user.name || "Not provided"} />
              <Detail label="Official email" value={user.email || "Not provided"} />
              <Detail label="Employee ID" value={user.employeeId || "Not provided"} />
              <Detail label="Institution" value={institutionName || "Not provided"} />
              <Detail label="Active workspace" value={TEACHER_ROLE_CONFIGS[role].label} />
              <Detail label="Available workspaces" value={workspaceNames || "Teacher"} />
              <Detail label="Academic year" value={academicYear || "Not selected"} />
            </dl>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <ShieldCheck className="size-5" />
              </span>
              <div>
                <CardTitle>Password &amp; Security</CardTitle>
                <CardDescription>Change your account password using the existing secure password flow.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-3 rounded-xl border border-[#E5E9EF] bg-[#F8FAFC] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <KeyRound className="mt-0.5 size-4 shrink-0 text-[#123B5A]" />
                <div>
                  <p className="text-sm font-semibold text-[#202936]">Account password</p>
                  <p className="mt-1 text-xs text-[#788391]">Your current password is required to make a change.</p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                className="w-full shrink-0 sm:w-auto"
                onClick={() => setPasswordModalOpen(true)}
              >
                Change password
              </Button>
            </div>

            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
              <Building2 className="mt-0.5 size-4 shrink-0" />
              <p>
                Teacher-specific notification, appearance, accessibility, active-session, and two-factor controls are not available yet.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <ChangePasswordModal
        isOpen={passwordModalOpen}
        onClose={() => setPasswordModalOpen(false)}
        institutionTheme
      />
    </div>
  )
}

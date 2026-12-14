import { NextResponse } from "next/server"
import { getTeacherSession } from "@/lib/auth/teacher-session"
import { resolveInstitutionBranding } from "@/lib/services/institution-branding.service"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params
  const teacherSession = await getTeacherSession(slug)

  if (!teacherSession) {
    return NextResponse.json(
      { success: false, error: "Teacher session required." },
      { status: 401, headers: { "Cache-Control": "private, no-store" } }
    )
  }

  try {
    const branding = await resolveInstitutionBranding(
      teacherSession.institution.id,
      teacherSession.institution.name
    )

    return NextResponse.json(
      {
        success: true,
        data: {
          displayName: branding.displayName,
          logoUrl: branding.logoUrl,
          themeConfig: branding.themeConfig,
        },
      },
      { headers: { "Cache-Control": "private, no-store" } }
    )
  } catch {
    return NextResponse.json(
      { success: false, error: "Unable to load campus branding." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } }
    )
  }
}

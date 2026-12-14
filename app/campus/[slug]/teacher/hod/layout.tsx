import { Suspense } from "react"
import { redirect } from "next/navigation"
import { requireTeacherSession } from "@/lib/auth/teacher-session"

async function HodLayoutResolver({
  params,
  children,
}: {
  params: Promise<{ slug: string }>
  children: React.ReactNode
}) {
  const { slug } = await params

  try {
    // TSEC-01: Enforce server-side route guard: must hold hod role
    await requireTeacherSession(slug, ["hod"])
  } catch (err) {
    console.warn(`[HodLayout] Access denied for campus ${slug}:`, err)
    redirect(`/campus/${slug}/teacher?error=unauthorized_hod_workspace`)
  }

  return <>{children}</>
}

export default function HodLayout({
  params,
  children,
}: {
  params: Promise<{ slug: string }>
  children: React.ReactNode
}) {
  return (
    <Suspense fallback={null}>
      <HodLayoutResolver params={params}>{children}</HodLayoutResolver>
    </Suspense>
  )
}

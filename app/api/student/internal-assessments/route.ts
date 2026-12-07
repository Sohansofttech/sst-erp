import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import db from "@/lib/db";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    const requestedStudentId = url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID" }, { status: 400 });
    }

    const { studentId } = await authorizeStudentOrParentAccess(session, requestedStudentId);

    const [assessments, approvals] = await Promise.all([
      db.assessmentRecord.findMany({
        where: {
          studentId,
          institutionId: session.institutionId,
        },
        include: {
          subject: true,
        },
        orderBy: { conductedDate: "desc" },
      }),
      db.approvalRequest.findMany({
        where: {
          institutionId: session.institutionId,
          requestType: "INTERNAL_ASSESSMENT",
        },
        select: {
          id: true,
          title: true,
          status: true,
          requestedDataJson: true,
        },
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
    ]);

    const approvalStatusMap = new Map<string, string>();
    const approvalMetaMap = new Map<string, any>();
    for (const apr of approvals) {
      let parsed: any = null;
      try {
        parsed = apr.requestedDataJson ? JSON.parse(apr.requestedDataJson) : null;
      } catch {}

      if (apr.id) {
        approvalStatusMap.set(apr.id.replace("apr-ia-", ""), apr.status);
        if (parsed) approvalMetaMap.set(apr.id.replace("apr-ia-", ""), parsed);
      }
      if (apr.title) {
        approvalStatusMap.set(apr.title.toLowerCase().trim(), apr.status);
        const stripped = apr.title.replace(/^ia(\s*(approval|published))?:\s*/i, "").toLowerCase().trim();
        if (stripped) {
          approvalStatusMap.set(stripped, apr.status);
          if (parsed) approvalMetaMap.set(stripped, parsed);
        }
      }
      if (parsed) {
        if (parsed.assessmentName) {
          approvalStatusMap.set(parsed.assessmentName.toLowerCase().trim(), apr.status);
          approvalMetaMap.set(parsed.assessmentName.toLowerCase().trim(), parsed);
        }
        if (parsed.title) {
          approvalStatusMap.set(String(parsed.title).toLowerCase().trim(), apr.status);
          approvalMetaMap.set(String(parsed.title).toLowerCase().trim(), parsed);
        }
        if (parsed.assessmentId) {
          approvalStatusMap.set(parsed.assessmentId, apr.status);
          approvalMetaMap.set(parsed.assessmentId, parsed);
        }
      }
    }

    // Build upcoming / scheduled IAs (including Offline IAs where marks are not published yet)
    const scheduledAssessments: any[] = [];
    const seenScheduled = new Set<string>();
    for (const item of assessments) {
      const nameKey = item.assessmentName.toLowerCase().trim();
      const canonicalId = `ia-${item.subjectId}-${encodeURIComponent(item.assessmentName).replace(/%/g, "_")}`;
      const meta =
        approvalMetaMap.get(canonicalId) ||
        approvalMetaMap.get(item.id) ||
        approvalMetaMap.get(nameKey);
      const status =
        approvalStatusMap.get(canonicalId) ||
        approvalStatusMap.get(item.id) ||
        approvalStatusMap.get(nameKey) ||
        "DRAFT";
      const isPublished = status === "APPROVED" || status === "PUBLISHED" || status === "LOCKED";
      if (!isPublished && !seenScheduled.has(canonicalId)) {
        seenScheduled.add(canonicalId);
        scheduledAssessments.push({
          id: item.id,
          assessmentName: item.assessmentName,
          subjectCode: item.subject.code,
          subjectName: item.subject.name,
          conductedDate: item.conductedDate,
          maxMarks: item.maxMarks,
          mode: meta?.mode || "OFFLINE",
          venue: meta?.venue || null,
          syllabus: meta?.syllabus || null,
          scheduledTime: meta?.scheduledTime || null,
          componentName: meta?.componentName || "Internal Assessment",
          status,
        });
      }
    }

    // Filter out DRAFT, PENDING, SUBMITTED, RETURNED marks — return ONLY published scores to students/parents
    const publishedAssessments = assessments.filter((item) => {
      const nameKey = item.assessmentName.toLowerCase().trim();
      const canonicalId = `ia-${item.subjectId}-${encodeURIComponent(item.assessmentName).replace(/%/g, "_")}`;
      const status =
        approvalStatusMap.get(canonicalId) ||
        approvalStatusMap.get(item.id) ||
        approvalStatusMap.get(nameKey);
      if (status) {
        return status === "APPROVED" || status === "PUBLISHED" || status === "LOCKED";
      }
      if (item.remarks && item.remarks.toUpperCase().includes("DRAFT")) {
        return false;
      }
      return true;
    });

    // Group by subject
    const subjectWiseMap = new Map<string, any>();
    publishedAssessments.forEach((item) => {
      const nameKey = item.assessmentName.toLowerCase().trim();
      const canonicalId = `ia-${item.subjectId}-${encodeURIComponent(item.assessmentName).replace(/%/g, "_")}`;
      const meta =
        approvalMetaMap.get(canonicalId) ||
        approvalMetaMap.get(item.id) ||
        approvalMetaMap.get(nameKey);
      const existing = subjectWiseMap.get(item.subjectId) || {
        subjectCode: item.subject.code,
        subjectName: item.subject.name,
        assessments: [],
        totalMarksScored: 0,
        totalMaxMarks: 0,
      };
      existing.assessments.push({
        id: item.id,
        assessmentName: item.assessmentName,
        marksObtained: item.marksObtained,
        maxMarks: item.maxMarks,
        weightage: item.weightage,
        remarks: item.remarks,
        conductedDate: item.conductedDate,
        mode: meta?.mode || "OFFLINE",
        venue: meta?.venue || null,
        syllabus: meta?.syllabus || null,
        scheduledTime: meta?.scheduledTime || null,
      });
      existing.totalMarksScored += item.marksObtained;
      existing.totalMaxMarks += item.maxMarks;
      subjectWiseMap.set(item.subjectId, existing);
    });

    const subjectWiseAssessments = Array.from(subjectWiseMap.values()).map((s) => ({
      ...s,
      percentage: s.totalMaxMarks > 0 ? Math.round((s.totalMarksScored / s.totalMaxMarks) * 100) : 0,
    }));

    return NextResponse.json({
      success: true,
      data: {
        assessments: publishedAssessments,
        subjectWise: subjectWiseAssessments,
        scheduledAssessments,
      },
    }, {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch internal assessments" },
      { status: err.name === "ForbiddenError" ? 403 : 500 }
    );
  }
}

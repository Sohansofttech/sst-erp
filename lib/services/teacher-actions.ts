"use server"

import { TeacherAuthError } from "@/lib/auth/teacher-session"
import {
  createAnnouncement,
  createAssignment,
  createInternalAssessment,
  createLearningMaterial,
  createLogBookEntry,
  createMentoringSession,
  createQuiz,
  createTeacherLeaveRequest,
  deleteLearningMaterial,
  escalateMenteeConcern,
  evaluateQuizSubmission,
  gradeAssignmentSubmission,
  publishApprovedSectionResult,
  publishAssignment,
  publishInternalAssessment,
  publishResultEntry,
  requestIACorrection,
  reviewSectionResultAsHod,
  reviewSubjectResultAsHod,
  reviewStudentLeaveRequest,
  reviewStudentLog,
  reviewTeacherLeaveRequest,
  reviewTeacherLogBookEntry,
  saveConfidentialMentorNote,
  saveIAMarks,
  saveResultMarks,
  saveSectionResultDraft,
  setStudentAttendanceDefaulterFlag,
  submitAttendance,
  submitSectionResultToHod,
  updateAssignment,
  updateInternalAssessment,
  updateInternalAssessmentStatus,
  updateLearningMaterial,
  updateQuiz,
  updateQuizStatus,
} from "@/lib/services/teacher.service"
import type { TeacherActionResult } from "./teacher-action-client"

function toSafeErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof TeacherAuthError || (err as { name?: string })?.name === "TeacherAuthError") {
    return (err as Error).message || fallback
  }
  if (err instanceof Error && err.message) {
    const msg = err.message.trim()
    // Avoid leaking raw Prisma / SQL internals while preserving clean user-facing validation errors
    if (
      /prisma|postgres|syntax error|unique constraint|foreign key|invocation/i.test(msg) &&
      !/^validation error:/i.test(msg)
    ) {
      return fallback
    }
    return msg
  }
  return fallback
}

async function runSafeAction<T>(
  actionName: string,
  fallbackError: string,
  fn: () => Promise<T>
): Promise<TeacherActionResult<T>> {
  try {
    const data = await fn()
    return { ok: true, data }
  } catch (err) {
    console.error(`[teacher-action:${actionName}]`, err)
    return { ok: false, error: toSafeErrorMessage(err, fallbackError) }
  }
}

export async function submitAttendanceAction(
  input: Parameters<typeof submitAttendance>[0]
) {
  return runSafeAction("submitAttendance", "Failed to save attendance.", () =>
    submitAttendance(input)
  )
}

export async function saveIAMarksAction(
  input: Parameters<typeof saveIAMarks>[0]
) {
  return runSafeAction("saveIAMarks", "Could not save IA marks.", () =>
    saveIAMarks(input)
  )
}

export async function createInternalAssessmentAction(
  input: Parameters<typeof createInternalAssessment>[0]
) {
  return runSafeAction("createInternalAssessment", "Could not create IA component.", () =>
    createInternalAssessment(input)
  )
}

export async function updateInternalAssessmentAction(
  assessmentId: string,
  input: Parameters<typeof updateInternalAssessment>[1]
) {
  return runSafeAction("updateInternalAssessment", "Could not update IA component.", () =>
    updateInternalAssessment(assessmentId, input)
  )
}

export async function publishInternalAssessmentAction(assessmentId: string) {
  return runSafeAction("publishInternalAssessment", "Could not publish assessment.", () =>
    publishInternalAssessment(assessmentId)
  )
}

export async function requestIACorrectionAction(
  assessmentId: string,
  correctionNote: string
) {
  return runSafeAction("requestIACorrection", "Could not submit correction request.", () =>
    requestIACorrection(assessmentId, correctionNote)
  )
}

export async function saveResultMarksAction(
  input: Parameters<typeof saveResultMarks>[0]
) {
  return runSafeAction("saveResultMarks", "Failed to save result marks.", () =>
    saveResultMarks(input)
  )
}

export async function publishResultEntryAction(
  resultEntryId: string,
  publicationStatus: Parameters<typeof publishResultEntry>[1],
  entryStatus?: Parameters<typeof publishResultEntry>[2]
) {
  return runSafeAction("publishResultEntry", "Could not publish results.", () =>
    publishResultEntry(resultEntryId, publicationStatus, entryStatus)
  )
}

export async function reviewSubjectResultAsHodAction(
  input: Parameters<typeof reviewSubjectResultAsHod>[0]
) {
  return runSafeAction("reviewSubjectResultAsHod", "Could not process subject result review.", () =>
    reviewSubjectResultAsHod(input)
  )
}

export async function saveSectionResultDraftAction(
  input: Parameters<typeof saveSectionResultDraft>[0]
) {
  return runSafeAction("saveSectionResultDraft", "Failed to save section result draft.", () =>
    saveSectionResultDraft(input)
  )
}

export async function submitSectionResultToHodAction(
  input: Parameters<typeof submitSectionResultToHod>[0]
) {
  return runSafeAction("submitSectionResultToHod", "Could not submit section result to HoD.", () =>
    submitSectionResultToHod(input)
  )
}

export async function publishApprovedSectionResultAction(
  input: Parameters<typeof publishApprovedSectionResult>[0]
) {
  return runSafeAction("publishApprovedSectionResult", "Failed to publish report cards.", () =>
    publishApprovedSectionResult(input)
  )
}

export async function reviewSectionResultAsHodAction(
  input: Parameters<typeof reviewSectionResultAsHod>[0]
) {
  return runSafeAction("reviewSectionResultAsHod", "Failed to process section result review.", () =>
    reviewSectionResultAsHod(input)
  )
}

export async function reviewStudentLeaveRequestAction(
  requestId: string,
  decision: "approved" | "rejected",
  reviewerRemarks?: string
) {
  return runSafeAction("reviewStudentLeaveRequest", "Failed to process student leave request.", () =>
    reviewStudentLeaveRequest(requestId, decision, reviewerRemarks)
  )
}

export async function createTeacherLeaveRequestAction(
  input: Parameters<typeof createTeacherLeaveRequest>[0]
) {
  return runSafeAction("createTeacherLeaveRequest", "Failed to submit leave request.", () =>
    createTeacherLeaveRequest(input)
  )
}

export async function reviewTeacherLeaveRequestAction(
  requestId: string,
  decision: "approved" | "rejected",
  substituteTeacherName?: string,
  reviewerRemarks?: string,
  substituteTeacherIdArg?: string
) {
  return runSafeAction("reviewTeacherLeaveRequest", "Failed to process faculty leave request.", () =>
    reviewTeacherLeaveRequest(
      requestId,
      decision,
      substituteTeacherName,
      reviewerRemarks,
      substituteTeacherIdArg
    )
  )
}

export async function createLogBookEntryAction(
  input: Parameters<typeof createLogBookEntry>[0]
) {
  return runSafeAction("createLogBookEntry", "Failed to submit lecture log entry.", () =>
    createLogBookEntry(input)
  )
}

export async function reviewStudentLogAction(
  reviewId: string,
  decision: "approved" | "returned",
  remarks?: string
) {
  return runSafeAction("reviewStudentLog", "Could not update student project log review.", () =>
    reviewStudentLog(reviewId, decision, remarks)
  )
}

export async function reviewTeacherLogBookEntryAction(
  entryId: string,
  decision: "approved" | "returned",
  remarks?: string
) {
  return runSafeAction("reviewTeacherLogBookEntry", "Could not review lecture log entry.", () =>
    reviewTeacherLogBookEntry(entryId, decision, remarks)
  )
}

export async function createMentoringSessionAction(
  input: Parameters<typeof createMentoringSession>[0]
) {
  return runSafeAction("createMentoringSession", "Failed to log mentoring session.", () =>
    createMentoringSession(input)
  )
}

export async function saveConfidentialMentorNoteAction(
  menteeId: string,
  note: string
) {
  return runSafeAction("saveConfidentialMentorNote", "Unable to save mentor note.", () =>
    saveConfidentialMentorNote(menteeId, note)
  )
}

export async function escalateMenteeConcernAction(
  menteeId: string,
  reason: string
) {
  return runSafeAction("escalateMenteeConcern", "Unable to escalate mentee concern.", () =>
    escalateMenteeConcern(menteeId, reason)
  )
}

export async function createAssignmentAction(
  input: Parameters<typeof createAssignment>[0]
) {
  return runSafeAction("createAssignment", "Failed to create assignment.", () =>
    createAssignment(input)
  )
}

export async function updateAssignmentAction(
  assignmentId: string,
  input: Parameters<typeof updateAssignment>[1]
) {
  return runSafeAction("updateAssignment", "Failed to update assignment.", () =>
    updateAssignment(assignmentId, input)
  )
}

export async function publishAssignmentAction(assignmentId: string) {
  return runSafeAction("publishAssignment", "Could not publish assignment.", () =>
    publishAssignment(assignmentId)
  )
}

export async function gradeAssignmentSubmissionAction(
  submissionId: string,
  obtainedMarks: number,
  feedback?: string
) {
  return runSafeAction("gradeAssignmentSubmission", "Could not grade assignment submission.", () =>
    gradeAssignmentSubmission(submissionId, obtainedMarks, feedback)
  )
}

export async function updateInternalAssessmentStatusAction(
  assessmentId: string,
  status: Parameters<typeof updateInternalAssessmentStatus>[1],
  remarks?: string
) {
  return runSafeAction("updateInternalAssessmentStatus", "Failed to update assessment status.", () =>
    updateInternalAssessmentStatus(assessmentId, status, remarks)
  )
}

export async function createLearningMaterialAction(
  input: Parameters<typeof createLearningMaterial>[0]
) {
  return runSafeAction("createLearningMaterial", "Failed to save study material.", () =>
    createLearningMaterial(input)
  )
}

export async function updateLearningMaterialAction(
  materialId: string,
  input: Parameters<typeof updateLearningMaterial>[1]
) {
  return runSafeAction("updateLearningMaterial", "Failed to update study material.", () =>
    updateLearningMaterial(materialId, input)
  )
}

export async function deleteLearningMaterialAction(materialId: string) {
  return runSafeAction("deleteLearningMaterial", "Could not delete study material.", () =>
    deleteLearningMaterial(materialId)
  )
}

export async function createQuizAction(
  input: Parameters<typeof createQuiz>[0]
) {
  return runSafeAction("createQuiz", "Failed to create quiz.", () =>
    createQuiz(input)
  )
}

export async function updateQuizAction(
  quizId: string,
  input: Parameters<typeof updateQuiz>[1]
) {
  return runSafeAction("updateQuiz", "Failed to update quiz.", () =>
    updateQuiz(quizId, input)
  )
}

export async function updateQuizStatusAction(
  quizId: string,
  status: Parameters<typeof updateQuizStatus>[1]
) {
  return runSafeAction("updateQuizStatus", "Could not update quiz status.", () =>
    updateQuizStatus(quizId, status)
  )
}

export async function evaluateQuizSubmissionAction(
  submissionId: string,
  score: number,
  feedback?: string
) {
  return runSafeAction("evaluateQuizSubmission", "Could not save quiz evaluation.", () =>
    evaluateQuizSubmission(submissionId, score, feedback)
  )
}

export async function createAnnouncementAction(
  input: Parameters<typeof createAnnouncement>[0]
) {
  return runSafeAction("createAnnouncement", "Failed to send announcement.", () =>
    createAnnouncement(input)
  )
}

export async function setStudentAttendanceDefaulterFlagAction(
  input: Parameters<typeof setStudentAttendanceDefaulterFlag>[0]
) {
  return runSafeAction(
    "setStudentAttendanceDefaulterFlag",
    "Failed to update attendance defaulter status.",
    () => setStudentAttendanceDefaulterFlag(input)
  )
}

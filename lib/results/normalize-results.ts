import type { ResultBatchItem, StudentSemesterResult, StudentSubjectResult } from "@/types/institution";

export function resultNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatResultNumber(value: unknown, decimals = 2): string {
  const number = resultNumber(value);
  return number === null ? "—" : number.toFixed(decimals);
}

const asRecord = (value: unknown): Record<string, any> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {};
const asText = (value: unknown, fallback = "—") => typeof value === "string" && value.trim() ? value : fallback;
const asNumber = (value: unknown, fallback = 0) => resultNumber(value) ?? fallback;

export function normalizeResultBatches(payload: unknown): ResultBatchItem[] {
  if (!Array.isArray(payload)) return [];
  return payload.map((item, batchIndex) => {
    const batch = asRecord(item);
    const sourceStudents = Array.isArray(batch.studentResults) ? batch.studentResults : [];
    const students = sourceStudents.map((value: unknown, studentIndex: number): StudentSemesterResult => {
      const student = asRecord(value);
      const sourceSubjects = Array.isArray(student.subjectResults) ? student.subjectResults : [];
      const subjects = sourceSubjects.map((value: unknown, subjectIndex: number): StudentSubjectResult => {
        const raw = asRecord(value);
        const internal = resultNumber(raw.iaMarksObtained ?? raw.internalMarks);
        const external = resultNumber(raw.semesterExamMarksObtained ?? raw.externalMarks);
        const total = resultNumber(raw.totalMarks);
        const maximum = resultNumber(raw.maxMarks);
        const credits = asNumber(raw.credits);
        const gradePoint = resultNumber(raw.gradePoint);
        const weighted = resultNumber(raw.totalWeightedScore) ?? (total !== null && maximum !== null && maximum > 0 ? total / maximum * 100 : null);
        const hasKnownStatus = raw.finalStatus !== undefined && raw.finalStatus !== null || typeof raw.isPassed === "boolean";
        const passed = raw.finalStatus ? raw.finalStatus === "Pass" : raw.isPassed === true;
        const unavailable = null as unknown as number;
        return {
          subjectId: asText(raw.subjectId, `subject-${subjectIndex}`), subjectCode: asText(raw.subjectCode), subjectName: asText(raw.subjectName), credits,
          iaMaxMarks: resultNumber(raw.iaMaxMarks) ?? unavailable, iaMarksObtained: internal ?? unavailable,
          iaPercentage: resultNumber(raw.iaPercentage) ?? unavailable, iaStatus: "Exempt", iaWeightageScore: unavailable,
          semesterExamMaxMarks: resultNumber(raw.semesterExamMaxMarks) ?? unavailable,
          semesterExamMarksObtained: external ?? unavailable,
          semesterExamPercentage: resultNumber(raw.semesterExamPercentage) ?? unavailable,
          semesterExamStatus: "Exempt", semesterExamWeightageScore: unavailable,
          totalWeightedScore: weighted ?? unavailable, letterGrade: asText(raw.letterGrade ?? raw.grade),
          gradePoint: gradePoint ?? unavailable, creditPoints: resultNumber(raw.creditPoints) ?? (gradePoint !== null ? credits * gradePoint : null) ?? unavailable,
          finalStatus: !hasKnownStatus ? "—" as StudentSubjectResult["finalStatus"] : raw.finalStatus === "Absent" ? "Absent" : passed ? "Pass" : "Fail",
        };
      });
      const registered = asNumber(student.totalCreditsRegistered, subjects.reduce((sum, subject) => sum + asNumber(subject.credits), 0));
      const earned = asNumber(student.totalCreditsEarned, subjects.filter(subject => subject.finalStatus === "Pass").reduce((sum, subject) => sum + asNumber(subject.credits), 0));
      const gradedSubjects = subjects.filter(subject => resultNumber(subject.gradePoint) !== null && asNumber(subject.credits) > 0);
      const gradedCredits = gradedSubjects.reduce((sum, subject) => sum + asNumber(subject.credits), 0);
      const points = gradedSubjects.reduce((sum, subject) => sum + (resultNumber(subject.gradePoint) ?? 0) * asNumber(subject.credits), 0);
      const derivedSgpa = gradedCredits > 0 ? points / gradedCredits : null;
      const sgpa = resultNumber(student.sgpa) ?? derivedSgpa;
      const backlogCodes = Array.isArray(student.backlogSubjectCodes) ? student.backlogSubjectCodes : Array.isArray(student.backlogSubjects) ? student.backlogSubjects : subjects.filter(subject => subject.finalStatus === "Fail").map(subject => subject.subjectCode);
      const hasBacklogs = student.hasBacklogs === true || backlogCodes.length > 0;
      const unavailable = null as unknown as number;
      return {
        studentId: asText(student.studentId, `student-${studentIndex}`), studentUniqueId: student.studentUniqueId,
        rollNumber: asText(student.rollNumber ?? student.rollNo), studentName: asText(student.studentName),
        classId: asText(student.classId, ""), className: student.className, sectionId: student.sectionId, sectionName: student.sectionName,
        subjectResults: subjects, totalCreditsRegistered: registered, totalCreditsEarned: earned,
        totalCreditPoints: resultNumber(student.totalCreditPoints) ?? (derivedSgpa !== null ? points : unavailable),
        sgpa: sgpa ?? unavailable, cgpa: resultNumber(student.cgpa) ?? unavailable,
        totalSubjects: asNumber(student.totalSubjects, subjects.length), passedSubjectsCount: asNumber(student.passedSubjectsCount, subjects.filter(subject => subject.finalStatus === "Pass").length),
        backlogSubjectsCount: asNumber(student.backlogSubjectsCount, backlogCodes.length), backlogSubjectCodes: backlogCodes,
        classification: asText(student.classification) as StudentSemesterResult["classification"],
        isAllPassed: student.isAllPassed ?? (subjects.length > 0 && subjects.every(subject => subject.finalStatus === "Pass")), hasBacklogs,
      };
    });
    const validSgpas = students.map(student => resultNumber(student.sgpa)).filter((value): value is number => value !== null);
    const average = resultNumber(batch.batchAverageSgpa) ?? (validSgpas.length ? validSgpas.reduce((sum, value) => sum + value, 0) / validSgpas.length : null);
    const status = batch.status === "Published" ? "Published" : batch.status === "Approved" ? "Approved" : batch.status === "Under Review" ? "Under Review" : "Draft";
    const totalStudents = resultNumber(batch.totalStudents) ?? students.length;
    const passedStudents = resultNumber(batch.passedStudents) ?? students.filter(student => student.isAllPassed).length;
    const hasKnownResultStatuses = sourceStudents.length > 0 && sourceStudents.every((value: unknown) => {
      const student = asRecord(value);
      const subjects = Array.isArray(student.subjectResults) ? student.subjectResults : [];
      return subjects.length > 0 && subjects.every((subject: unknown) => {
        const raw = asRecord(subject);
        return raw.finalStatus !== undefined && raw.finalStatus !== null || typeof raw.isPassed === "boolean";
      });
    });
    const uniqueValues = (values: unknown[]) => Array.from(new Set(values.filter((value): value is string => typeof value === "string" && value.length > 0)));
    const classIds = uniqueValues(students.map(student => student.classId));
    const classNames = uniqueValues(students.map(student => student.className ?? ""));
    const courseIds = uniqueValues(sourceStudents.map((value: unknown) => asRecord(value).courseId));
    const courseNames = uniqueValues(sourceStudents.map((value: unknown) => asRecord(value).courseName));
    const sectionNames = uniqueValues(students.map(student => student.sectionName ?? ""));
    const passPercentage = resultNumber(batch.passPercentage) ?? (hasKnownResultStatuses && totalStudents > 0 ? passedStudents / totalStudents * 100 : null);
    const unavailable = null as unknown as number;
    return {
      id: asText(batch.id, `batch-${batchIndex}`), institutionId: asText(batch.institutionId, ""), batchName: asText(batch.batchName ?? batch.name),
      academicYearId: asText(batch.academicYearId, ""), academicYearName: asText(batch.academicYearName ?? asRecord(batch.academicYear).name),
      courseId: asText(batch.courseId, courseIds.length === 1 ? courseIds[0] : ""), courseName: asText(batch.courseName, courseNames.length === 1 ? courseNames[0] : courseNames.length > 1 ? "Multiple courses" : "—"),
      classId: asText(batch.classId, classIds.length === 1 ? classIds[0] : classIds.length > 1 ? "ALL" : ""),
      className: asText(batch.className, classNames.length === 1 ? classNames[0] : classNames.length > 1 ? "Multiple classes" : "—"),
      sectionId: asText(batch.sectionId, ""), sectionName: asText(batch.sectionName, sectionNames.length === 1 ? sectionNames[0] : sectionNames.length > 1 ? "Multiple sections" : "—"), semester: asNumber(batch.semester),
      examinationId: batch.examinationId, examinationName: batch.examinationName, gradingScaleId: asText(batch.gradingScaleId, ""),
      iaWeightage: resultNumber(batch.iaWeightage) ?? unavailable, semesterExamWeightage: resultNumber(batch.semesterExamWeightage) ?? unavailable, minPassingPercentage: resultNumber(batch.minPassingPercentage) ?? unavailable,
      status, totalStudents, passedStudents, backlogStudents: asNumber(batch.backlogStudents, students.filter(student => student.hasBacklogs).length),
      passPercentage: passPercentage ?? unavailable, batchAverageSgpa: average ?? unavailable,
      preparedBy: asText(batch.preparedBy, ""), preparedAt: asText(batch.preparedAt, ""), publishedAt: batch.publishedAt ?? undefined,
      studentResults: students, createdAt: asText(batch.createdAt, ""), updatedAt: asText(batch.updatedAt, ""),
    };
  });
}

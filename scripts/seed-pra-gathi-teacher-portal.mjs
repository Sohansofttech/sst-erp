import "dotenv/config"
import pg from "pg"

const { Pool } = pg
const SEED_KEY = "pra-gathi-sumit-teacher-portal-v1"
const INSTITUTION_SLUG = "pra-gathi"
const TEACHER_EMAIL = "kumar494652@gmail.com"
const EMPLOYEE_ID = "FAC-7750"
const TARGET_YEAR = "2026-27"
const DEPARTMENT_ID = "9b875080-8a24-4ea5-9b0d-b7f6a5723101"
const SUBJECT_IDS = {
  "1st PUC": "seed-sumit-science-1puc-v1",
  "II PUC": "seed-sumit-science-2puc-v1",
}
const SLOT_IDS = [
  "seed-sumit-slot-mon-1puc-v1", "seed-sumit-slot-tue-1puc-v1",
  "seed-sumit-slot-wed-1puc-v1", "seed-sumit-slot-thu-1puc-v1",
  "seed-sumit-slot-fri-1puc-v1", "seed-sumit-slot-mon-2puc-v1",
  "seed-sumit-slot-tue-2puc-v1", "seed-sumit-slot-wed-2puc-v1",
  "seed-sumit-slot-thu-2puc-v1", "seed-sumit-slot-fri-2puc-v1",
]
const ASSIGNMENT_IDS = ["seed-sumit-assignment-1puc-v1", "seed-sumit-assignment-2puc-v1"]
const MATERIAL_IDS = ["seed-sumit-material-1puc-v1", "seed-sumit-material-2puc-v1"]
const QUIZ_ID = "seed-sumit-science-quiz-v1"
const QUESTION_IDS = ["seed-sumit-quiz-q1-v1", "seed-sumit-quiz-q2-v1", "seed-sumit-quiz-q3-v1", "seed-sumit-quiz-q4-v1"]
const EXAM_ID = "seed-sumit-science-internal-results-v1"
const SAMPLE_FACULTY = [
  {
    id: "57338b86-c97b-42d4-8c49-770c06a73711",
    userId: "e5172879-167c-4b95-a022-506c53cfd511",
    employeeId: "SAMPLE-SCI-01",
    fullName: "Sample Science Faculty 1",
    email: "sample.science.faculty1@pra-gathi.invalid",
    className: "1st PUC",
    days: ["MONDAY", "WEDNESDAY", "FRIDAY"],
    startTime: "11:00",
    endTime: "11:45",
  },
  {
    id: "5d1a8ccb-625a-4ed2-958d-dc83d740a22f",
    userId: "91c2462d-f389-41d9-9e50-1ce6b31d6c72",
    employeeId: "SAMPLE-SCI-02",
    fullName: "Sample Science Faculty 2",
    email: "sample.science.faculty2@pra-gathi.invalid",
    className: "II PUC",
    days: ["TUESDAY", "WEDNESDAY", "THURSDAY"],
    startTime: "12:00",
    endTime: "12:45",
  },
]
const SAMPLE_FACULTY_SLOT_IDS = SAMPLE_FACULTY.flatMap((faculty) => faculty.days.map((day) => `seed-hod-slot-${faculty.employeeId.toLowerCase()}-${day.toLowerCase()}-v1`))
const HOD_LEAVE_ID = "seed-hod-leave-approval-v1"
const HOD_IA_APPROVAL_IDS = ["seed-hod-ia-approval-1puc-v1", "seed-hod-ia-approval-2puc-v1"]
const HOD_FACULTY_ATTENDANCE_ID = "seed-hod-faculty-attendance-v1"
const dbUrl = process.env.DATABASE_URL

if (!dbUrl) throw new Error("DATABASE_URL is required (load it from .env or the environment).")

const pool = new Pool({
  connectionString: dbUrl,
  ssl: dbUrl.includes("localhost") || dbUrl.includes("127.0.0.1") ? false : { rejectUnauthorized: false },
})

const json = (value) => JSON.stringify(value)

async function loadContext(client) {
  const institutionResult = await client.query(
    `SELECT id::text, name, slug FROM institutions WHERE slug = $1`,
    [INSTITUTION_SLUG],
  )
  if (institutionResult.rowCount !== 1) throw new Error(`Expected exactly one institution with slug ${INSTITUTION_SLUG}.`)
  const institution = institutionResult.rows[0]

  const teacherResult = await client.query(
    `SELECT t.id::text, t."userId"::text, t."employeeId", t.department, t.designation,
            u.email, COALESCE(u."fullName", u.name) AS "fullName"
       FROM teachers t JOIN users u ON u.id::text = t."userId"::text
      WHERE t."institutionId" = $1 AND lower(u.email) = lower($2) AND t."employeeId" = $3`,
    [institution.id, TEACHER_EMAIL, EMPLOYEE_ID],
  )
  if (teacherResult.rowCount !== 1) throw new Error(`Expected one teacher matching ${TEACHER_EMAIL} and ${EMPLOYEE_ID} in ${INSTITUTION_SLUG}.`)
  const teacher = teacherResult.rows[0]

  const yearResult = await client.query(
    `SELECT id::text, name, "startDate", "endDate" FROM academic_years
      WHERE "institutionId" = $1 AND name = $2`,
    [institution.id, TARGET_YEAR],
  )
  if (yearResult.rowCount !== 1) throw new Error(`Expected exactly one ${TARGET_YEAR} academic year for ${INSTITUTION_SLUG}.`)
  const academicYear = yearResult.rows[0]

  const sectionsResult = await client.query(
    `SELECT s.id::text AS "sectionId", s.name AS "sectionName", s."classTeacherStaffId"::text AS "classTeacherId",
            c.id::text AS "classId", c.name AS "className", c."courseId"::text AS "courseId",
            c.semester AS "classSemester", c.code AS "classCode"
       FROM "Section" s JOIN "Class" c ON c.id = s."classId"
      WHERE s."institutionId" = $1::uuid AND c."institutionId" = $1::uuid
        AND c."academicYearId" = $2::uuid AND s.status = 'ACTIVE' AND c."isActive" = true
        AND c.name IN ('1st PUC', 'II PUC') AND s.name = 'Section A'
      ORDER BY c.name`,
    [institution.id, academicYear.id],
  )
  if (sectionsResult.rowCount !== 2 || new Set(sectionsResult.rows.map((row) => row.className)).size !== 2) {
    throw new Error("Expected one active Section A each in 1st PUC and II PUC for 2026-27.")
  }
  const sections = Object.fromEntries(sectionsResult.rows.map((row) => [row.className, row]))

  const studentsResult = await client.query(
    `SELECT DISTINCT ON (s.id) s.id::text AS "studentId", s."fullName", s."currentClassId"::text AS "currentClassId",
            s."currentSectionId"::text AS "currentSectionId", s."currentSemester", s."currentSection",
            s."currentAcademicYearId"::text AS "currentAcademicYearId", e.id::text AS "enrollmentId",
            e."courseId"::text AS "courseId", e.section AS "enrollmentSection", c.name AS "className"
       FROM enrollments e
       JOIN "Student" s ON s.id::text = e."studentId" AND s."institutionId"::text = e."institutionId"
       JOIN "Class" c ON c."courseId"::text = e."courseId"::text
                     AND c."institutionId"::text = e."institutionId"
                     AND c."academicYearId"::text = e."academicYearId"
       JOIN "Section" sec ON sec."classId" = c.id AND sec."institutionId" = c."institutionId"
                          AND sec.name = 'Section A' AND sec.status = 'ACTIVE'
      WHERE e."institutionId" = $1 AND e."academicYearId" = $2
        AND e.status = 'ACTIVE' AND s.status = 'ACTIVE' AND s."currentAcademicYearId" = $2::uuid
        AND c.name IN ('1st PUC', 'II PUC') AND e.section = 'A'
      ORDER BY s.id, e.id`,
    [institution.id, academicYear.id],
  )
  const studentsByClass = { "1st PUC": [], "II PUC": [] }
  for (const student of studentsResult.rows) {
    if (!studentsByClass[student.className]) throw new Error(`Unexpected class mapping for student ${student.studentId}.`)
    studentsByClass[student.className].push(student)
  }
  if (studentsByClass["1st PUC"].length !== 31 || studentsByClass["II PUC"].length !== 72) {
    throw new Error(`Expected 31 current enrolled 1st PUC students and 72 II PUC students; found ${studentsByClass["1st PUC"].length} and ${studentsByClass["II PUC"].length}.`)
  }
  if (studentsResult.rowCount !== 103) throw new Error(`Expected 103 unique active enrolled students, found ${studentsResult.rowCount}.`)

  const subjectCollision = await client.query(
    `SELECT id, code FROM subjects WHERE "institutionId" = $1 AND code IN ('SCI-1PUC-SUMIT', 'SCI-2PUC-SUMIT')`,
    [institution.id],
  )
  for (const row of subjectCollision.rows) {
    if (!Object.values(SUBJECT_IDS).includes(row.id)) {
      throw new Error(`Subject code ${row.code} already belongs to another row (${row.id}); refusing to overwrite it.`)
    }
  }

  return { institution, teacher, academicYear, sections, studentsByClass }
}

async function ensureStateTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS teacher_portal_seed_state (
      seed_key text NOT NULL,
      "institutionId" uuid NOT NULL,
      record_type text NOT NULL,
      record_id text NOT NULL,
      previous_values jsonb NOT NULL,
      PRIMARY KEY (seed_key, record_type, record_id)
    )
  `)
}

async function saveSnapshot(client, institutionId, type, id, values) {
  await client.query(
    `INSERT INTO teacher_portal_seed_state (seed_key, "institutionId", record_type, record_id, previous_values)
     VALUES ($1, $2::uuid, $3, $4, $5::jsonb) ON CONFLICT (seed_key, record_type, record_id) DO NOTHING`,
    [SEED_KEY, institutionId, type, id, json(values)],
  )
}

async function applySeed(client, context) {
  const { institution, teacher, academicYear, sections, studentsByClass } = context
  const institutionId = institution.id
  const sampleUserIds = SAMPLE_FACULTY.map((row) => row.userId)
  const sampleTeacherIds = SAMPLE_FACULTY.map((row) => row.id)

  const existingDepartment = await client.query(
    `SELECT id::text, name, code FROM "Department" WHERE "institutionId" = $1::uuid AND (code = 'SCI' OR lower(name) = 'science')`,
    [institutionId],
  )
  if (existingDepartment.rows.some((row) => row.id !== DEPARTMENT_ID)) {
    throw new Error("A Science department already exists with a different ID; refusing to overwrite it.")
  }

  const existingTeacherDepartment = await client.query(
    `SELECT department FROM teachers WHERE id::text = $1 AND "institutionId" = $2`,
    [teacher.id, institutionId],
  )
  if (!['General Department', 'Science'].includes(existingTeacherDepartment.rows[0]?.department)) {
    throw new Error(`Teacher department changed to ${existingTeacherDepartment.rows[0]?.department}; refusing to overwrite it.`)
  }
  if (!['General Department', 'Science'].includes(teacher.department)) {
    throw new Error(`Unexpected original teacher department ${teacher.department}; refusing to proceed.`)
  }

  const departmentResult = await client.query(
    `SELECT id::text, name, code, "hodStaffId"::text AS "hodStaffId"
       FROM "Department" WHERE id = $1::uuid AND "institutionId" = $2::uuid`,
    [DEPARTMENT_ID, institutionId],
  )
  if (departmentResult.rowCount !== 1 || departmentResult.rows[0].name !== 'Science') {
    throw new Error("The expected Science department is missing; refusing to set the HoD link.")
  }
  const currentHodId = departmentResult.rows[0].hodStaffId
  if (currentHodId && currentHodId !== teacher.id) {
    throw new Error("The Science department already has another HoD; refusing to replace them.")
  }

  const otherScienceTeachers = await client.query(
    `SELECT id::text FROM teachers WHERE "institutionId" = $1 AND lower(department) = 'science'
       AND id::text <> $2 AND id::text <> ALL($3::text[])`,
    [institutionId, teacher.id, sampleTeacherIds],
  )
  if (otherScienceTeachers.rowCount > 0) {
    console.log(`Using ${otherScienceTeachers.rowCount} existing Science faculty record(s); retaining the stable sample faculty already created by this seed.`)
  }

  const sampleEmailCollision = await client.query(
    `SELECT id::text, "institutionId", email FROM users
      WHERE email = ANY($1::text[]) OR id::text = ANY($2::text[])`,
    [SAMPLE_FACULTY.map((row) => row.email), sampleUserIds],
  )
  for (const row of sampleEmailCollision.rows) {
    const expected = SAMPLE_FACULTY.find((faculty) => faculty.userId === row.id && faculty.email === row.email)
    if (!expected || row.institutionId !== institutionId) {
      throw new Error("A reserved sample faculty identity is already in use; refusing to attach it to another account.")
    }
  }
  const sampleTeacherCollision = await client.query(
    `SELECT id::text, "institutionId", "userId"::text AS "userId", "employeeId" FROM teachers
      WHERE id::text = ANY($1::text[]) OR ("institutionId" = $2 AND "employeeId" = ANY($3::text[]))`,
    [sampleTeacherIds, institutionId, SAMPLE_FACULTY.map((row) => row.employeeId)],
  )
  for (const row of sampleTeacherCollision.rows) {
    const expected = SAMPLE_FACULTY.find((faculty) => faculty.id === row.id && faculty.userId === row.userId && faculty.employeeId === row.employeeId)
    if (!expected || row.institutionId !== institutionId) {
      throw new Error("A reserved sample faculty record is already in use; refusing to overwrite it.")
    }
  }

  for (const section of Object.values(sections)) {
    if (section.classTeacherId && section.classTeacherId !== teacher.id) {
      throw new Error(`${section.className} Section A already has a different class teacher; refusing to replace them.`)
    }
  }
  for (const student of Object.values(studentsByClass).flat()) {
    const target = sections[student.className]
    const semester = student.className === '1st PUC' ? 1 : 2
    const existingIsSeeded = student.currentClassId === target.classId && student.currentSectionId === target.sectionId && student.currentSemester === semester
    if (!existingIsSeeded && (student.currentClassId || student.currentSectionId)) {
      throw new Error(`Student ${student.studentId} already has class/section IDs; refusing to overwrite them.`)
    }
    if (student.currentAcademicYearId !== academicYear.id || student.enrollmentSection !== 'A') {
      throw new Error(`Student ${student.studentId} does not match the active year/section; refusing to link it.`)
    }
  }

  await ensureStateTable(client)
  await saveSnapshot(client, institutionId, 'teacher', teacher.id, { department: teacher.department })
  await saveSnapshot(client, institutionId, 'department', DEPARTMENT_ID, { hodStaffId: currentHodId })
  for (const section of Object.values(sections).filter((row) => row.className === '1st PUC')) {
    await saveSnapshot(client, institutionId, 'section', section.sectionId, { classTeacherStaffId: section.classTeacherId })
  }
  for (const student of Object.values(studentsByClass).flat()) {
    await saveSnapshot(client, institutionId, 'student', student.studentId, {
      currentClassId: student.currentClassId,
      currentSectionId: student.currentSectionId,
      currentSemester: student.currentSemester,
      currentSection: student.currentSection,
    })
  }

  await client.query(
    `INSERT INTO "Department" (id, "institutionId", name, code, description, status, "createdAt", "updatedAt")
     VALUES ($1::uuid, $2::uuid, 'Science', 'SCI', 'Science department for teacher portal subject assignments.', 'ACTIVE', now(), now())
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, code = EXCLUDED.code, "updatedAt" = now()
     WHERE "Department"."institutionId" = EXCLUDED."institutionId"`,
    [DEPARTMENT_ID, institutionId],
  )
  await client.query(
    `UPDATE "Department" SET "hodStaffId" = $1::uuid, "updatedAt" = now()
      WHERE id = $2::uuid AND "institutionId" = $3::uuid AND ("hodStaffId" IS NULL OR "hodStaffId" = $1::uuid)`,
    [teacher.id, DEPARTMENT_ID, institutionId],
  )

  for (const [className, section] of Object.entries(sections)) {
    const semester = className === '1st PUC' ? 1 : 2
    const subjectId = SUBJECT_IDS[className]
    const subjectCode = className === '1st PUC' ? 'SCI-1PUC-SUMIT' : 'SCI-2PUC-SUMIT'
    await client.query(
      `INSERT INTO subjects (id, "institutionId", "courseId", code, name, semester, credits, "isElective", "departmentId", type, "hoursPerWeek", description, status, "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, 'Science', $5, 4, false, $6::uuid, 'CORE_THEORY', 5, 'Science subject taught by Sumit Kumar in ${className}.', 'ACTIVE', now(), now())
       ON CONFLICT ("institutionId", code) DO UPDATE SET name = EXCLUDED.name, "departmentId" = EXCLUDED."departmentId", "updatedAt" = now()
       WHERE subjects.id = EXCLUDED.id`,
      [subjectId, institutionId, section.courseId, subjectCode, semester, DEPARTMENT_ID],
    )

    if (className === '1st PUC') {
      await client.query(
        `UPDATE "Section" SET "classTeacherStaffId" = $1::uuid, "updatedAt" = now()
          WHERE id = $2::uuid AND "institutionId" = $3::uuid AND ("classTeacherStaffId" IS NULL OR "classTeacherStaffId" = $1::uuid)`,
        [teacher.id, section.sectionId, institutionId],
      )
    }
    await client.query(
      `UPDATE "Student" SET "currentClassId" = $1::uuid, "currentSectionId" = $2::uuid,
                              "currentSemester" = $3, "currentSection" = 'A', "updatedAt" = now()
        WHERE id::text = ANY($4::text[]) AND "institutionId"::text = $5`,
      [section.classId, section.sectionId, semester, studentsByClass[className].map((row) => row.studentId), institutionId],
    )
  }
  await client.query(`UPDATE teachers SET department = 'Science' WHERE id::text = $1 AND "institutionId" = $2`, [teacher.id, institutionId])

  for (const faculty of SAMPLE_FACULTY) {
    await client.query(
      `INSERT INTO users (id, "institutionId", email, "passwordHash", role, "fullName", "isActive", name, status, "createdAt", "updatedAt")
       VALUES ($1, $2, $3, NULL, 'TEACHER', $4, false, $4, 'ACTIVE', now(), now())
       ON CONFLICT (id) DO UPDATE SET "fullName" = EXCLUDED."fullName", name = EXCLUDED.name, "isActive" = false, "updatedAt" = now()
       WHERE users."institutionId" = EXCLUDED."institutionId" AND users.email = EXCLUDED.email`,
      [faculty.userId, institutionId, faculty.email, faculty.fullName],
    )
    await client.query(
      `INSERT INTO teachers (id, "institutionId", "userId", "employeeId", department, designation, "createdAt")
       VALUES ($1, $2, $3, $4, 'Science', 'Assistant Professor (Sample)', now())
       ON CONFLICT (id) DO UPDATE SET department = 'Science', designation = EXCLUDED.designation
       WHERE teachers."institutionId" = EXCLUDED."institutionId" AND teachers."userId" = EXCLUDED."userId"`,
      [faculty.id, institutionId, faculty.userId, faculty.employeeId],
    )
  }

  const timetableRows = []
  for (const [classIndex, className] of ['1st PUC', 'II PUC'].entries()) {
    const section = sections[className]
    const subjectId = SUBJECT_IDS[className]
    const semester = classIndex + 1
    for (const [dayIndex, day] of ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'].entries()) {
      const id = SLOT_IDS[classIndex * 5 + dayIndex]
      const start = classIndex === 0 ? '09:00' : '10:00'
      const end = classIndex === 0 ? '09:45' : '10:45'
      await client.query(
        `INSERT INTO timetable_slots (id, "institutionId", "courseId", semester, section, "subjectId", "teacherId", "dayOfWeek", "startTime", "endTime", "roomNumber", "academicYearId", "sectionId", status, remarks)
         VALUES ($1, $2, $3, $4, 'A', $5, $6, $7::"DayOfWeek", $8, $9, $10, $11::uuid, $12::uuid, 'ACTIVE', 'Seeded for Sumit Kumar teacher portal')
         ON CONFLICT (id) DO UPDATE SET "teacherId" = EXCLUDED."teacherId", "subjectId" = EXCLUDED."subjectId", "sectionId" = EXCLUDED."sectionId", "updatedAt" = now()
         WHERE timetable_slots."institutionId" = EXCLUDED."institutionId"`,
        [id, institutionId, section.courseId, semester, subjectId, teacher.id, day, start, end, classIndex === 0 ? 'PUC Room 1' : 'PUC Room 2', academicYear.id, section.sectionId],
      )
      timetableRows.push({ id, day, className })
    }
  }

  for (const faculty of SAMPLE_FACULTY) {
    const section = sections[faculty.className]
    const classIndex = faculty.className === '1st PUC' ? 0 : 1
    const semester = classIndex + 1
    const subjectId = SUBJECT_IDS[faculty.className]
    for (const day of faculty.days) {
      const id = `seed-hod-slot-${faculty.employeeId.toLowerCase()}-${day.toLowerCase()}-v1`
      await client.query(
        `INSERT INTO timetable_slots (id, "institutionId", "courseId", semester, section, "subjectId", "teacherId", "dayOfWeek", "startTime", "endTime", "roomNumber", "academicYearId", "sectionId", status, remarks)
         VALUES ($1, $2, $3, $4, 'A', $5, $6, $7::"DayOfWeek", $8, $9, $10, $11::uuid, $12::uuid, 'ACTIVE', 'Seeded inactive sample faculty workload')
         ON CONFLICT (id) DO UPDATE SET "teacherId" = EXCLUDED."teacherId", "subjectId" = EXCLUDED."subjectId", "sectionId" = EXCLUDED."sectionId", "updatedAt" = now()
         WHERE timetable_slots."institutionId" = EXCLUDED."institutionId"`,
        [id, institutionId, section.courseId, semester, subjectId, faculty.id, day, faculty.startTime, faculty.endTime, classIndex === 0 ? 'PUC Room 1' : 'PUC Room 2', academicYear.id, section.sectionId],
      )
    }
  }

  const assignmentStudents = Object.values(studentsByClass).flat()
  for (const [classIndex, className] of ['1st PUC', 'II PUC'].entries()) {
    const assignmentId = ASSIGNMENT_IDS[classIndex]
    const subjectId = SUBJECT_IDS[className]
    await client.query(
      `INSERT INTO assignments (id, "institutionId", "subjectId", title, description, "dueDate", "totalPoints", "createdAt")
       VALUES ($1, $2, $3, $4, $5, '2026-12-16T23:59:00Z', 20, now())
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description
       WHERE assignments."institutionId" = EXCLUDED."institutionId"`,
      [assignmentId, institutionId, subjectId, `${className} Science: Unit 1 Review`, `Sample teacher portal assignment for ${className}. Submit concise answers on the current science unit.`],
    )
    for (const [index, student] of studentsByClass[className].entries()) {
      await client.query(
        `INSERT INTO assignment_submissions (id, "institutionId", "assignmentId", "studentId", "textContent", "submittedAt", status)
         VALUES ($1, $2, $3, $4, $5, now() - (($6::int % 8) || ' hours')::interval, 'SUBMITTED')
         ON CONFLICT ("assignmentId", "studentId") DO UPDATE SET "textContent" = EXCLUDED."textContent", status = EXCLUDED.status
         WHERE assignment_submissions.id = EXCLUDED.id AND assignment_submissions."institutionId" = EXCLUDED."institutionId"`,
        [`seed-sumit-submission-${classIndex + 1}-${student.studentId}`, institutionId, assignmentId, student.studentId, 'Sample response submitted for the current science unit.', index],
      )
    }

    const materialId = MATERIAL_IDS[classIndex]
    await client.query(
      `INSERT INTO lms_course_materials (id, "institutionId", "subjectId", title, description, "fileUrl", "fileType", "fileSizeBytes", "unitNumber", "uploadedAt")
       VALUES ($1, $2, $3, $4, $5, '/materials/science/unit-1-notes.pdf', 'PDF', 512000, 1, now())
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description
       WHERE lms_course_materials."institutionId" = EXCLUDED."institutionId"`,
      [materialId, institutionId, subjectId, `${className} Science: Unit 1 Notes`, `Sample study notes linked to the ${className} Science subject.`],
    )

    for (const student of studentsByClass[className]) {
      await client.query(
        `INSERT INTO attendance_records (id, "institutionId", "studentId", "enrollmentId", "subjectId", date, status, remarks)
         VALUES ($1, $2, $3, $4, $5, '2026-12-08T00:00:00Z', 'PRESENT', 'Sample attendance record for the Science period')
         ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, remarks = EXCLUDED.remarks
         WHERE attendance_records."institutionId" = EXCLUDED."institutionId"`,
        [`seed-sumit-attendance-${classIndex + 1}-${student.studentId}`, institutionId, student.studentId, student.enrollmentId, subjectId],
      )
      const marks = 12 + ((student.studentId.charCodeAt(0) + classIndex) % 9)
      await client.query(
        `INSERT INTO assessment_records (id, "institutionId", "studentId", "enrollmentId", "subjectId", "assessmentName", "maxMarks", "marksObtained", weightage, remarks, "conductedDate")
         VALUES ($1, $2, $3, $4, $5, 'Science Unit Test 1', 20, $6, 10, 'Sample internal assessment mark', '2026-12-05T00:00:00Z')
         ON CONFLICT (id) DO UPDATE SET "marksObtained" = EXCLUDED."marksObtained", remarks = EXCLUDED.remarks
         WHERE assessment_records."institutionId" = EXCLUDED."institutionId"`,
        [`seed-sumit-ia-${classIndex + 1}-${student.studentId}`, institutionId, student.studentId, student.enrollmentId, subjectId, marks],
      )
    }
  }

  const currentDate = new Date().toLocaleDateString("en-CA")
  const futureLeaveStart = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)
  const futureLeaveEnd = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10)
  const attendancePayload = {
    date: currentDate,
    department: 'Science',
    markedBy: teacher.fullName,
    entries: [
      { teacherId: teacher.id, status: 'present', remarks: 'Sample faculty attendance entry.' },
      ...SAMPLE_FACULTY.map((faculty, index) => ({
        teacherId: faculty.id,
        status: index === 0 ? 'present' : 'late',
        remarks: 'Sample faculty attendance entry.',
      })),
    ],
  }
  await client.query(
    `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status, "reviewedByUserId", "createdAt", "reviewedAt")
     VALUES ($1, $2, $3, 'FACULTY_ATTENDANCE', $4, $5, 'APPROVED', $3, now(), now())
     ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "requestedDataJson" = EXCLUDED."requestedDataJson", status = 'APPROVED', "reviewedByUserId" = EXCLUDED."reviewedByUserId", "createdAt" = now(), "reviewedAt" = now()
     WHERE approval_requests."institutionId" = EXCLUDED."institutionId"`,
    [HOD_FACULTY_ATTENDANCE_ID, institutionId, teacher.userId, `Faculty Attendance: Science (${currentDate})`, json(attendancePayload)],
  )

  const leavePayload = {
    teacherId: SAMPLE_FACULTY[1].id,
    teacherName: SAMPLE_FACULTY[1].fullName,
    department: 'Science',
    leaveType: 'Casual Leave',
    fromDate: futureLeaveStart,
    toDate: futureLeaveEnd,
    daysCount: 2,
    reason: 'Sample leave request for HoD approval workflow.',
    substituteTeacherId: SAMPLE_FACULTY[0].id,
    substituteTeacherName: SAMPLE_FACULTY[0].fullName,
    handoverNotes: 'Sample handover notes for the scheduled Science classes.',
  }
  await client.query(
    `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status)
     VALUES ($1, $2, $3, 'LEAVE', $4, $5, 'PENDING')
     ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "requestedDataJson" = EXCLUDED."requestedDataJson", status = 'PENDING', "createdAt" = now()
     WHERE approval_requests."institutionId" = EXCLUDED."institutionId"`,
    [HOD_LEAVE_ID, institutionId, SAMPLE_FACULTY[1].userId, `Casual Leave: ${futureLeaveStart} to ${futureLeaveEnd} (2 days)`, json(leavePayload)],
  )

  for (const [index, className] of ['1st PUC', 'II PUC'].entries()) {
    const subjectId = SUBJECT_IDS[className]
    const requestPayload = {
      title: 'Science Unit Test 1',
      subjectId,
      className,
      sectionId: `sec-${className === '1st PUC' ? '10' : '11'}a`,
      mode: 'OFFLINE',
      componentName: 'Theory / Written Test',
    }
    await client.query(
      `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status)
       VALUES ($1, $2, $3, 'INTERNAL_ASSESSMENT', $4, $5, 'PENDING')
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "requestedDataJson" = EXCLUDED."requestedDataJson", status = 'PENDING', "createdAt" = now()
       WHERE approval_requests."institutionId" = EXCLUDED."institutionId"`,
      [HOD_IA_APPROVAL_IDS[index], institutionId, teacher.userId, `IA Approval: ${className} Science Unit Test 1`, json(requestPayload)],
    )
  }

  await client.query(
    `INSERT INTO quizzes (id, "institutionId", "subjectId", title, "durationMinutes", "totalPoints", "createdAt")
     VALUES ($1, $2, $3, 'Science Unit 1 Check-in', 20, 20, now())
     ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title
     WHERE quizzes."institutionId" = EXCLUDED."institutionId"`,
    [QUIZ_ID, institutionId, SUBJECT_IDS['1st PUC']],
  )
  const questions = [
    ['Which organelle is the main site of cellular respiration?', 'Nucleus', 'Mitochondrion', 'Ribosome', 'Golgi apparatus', 'B', 5],
    ['What is the SI unit of force?', 'Joule', 'Watt', 'Newton', 'Pascal', 'C', 5],
    ['A solution with pH 7 is generally:', 'Acidic', 'Neutral', 'Basic', 'Saturated', 'B', 5],
    ['Which process converts liquid water into water vapour?', 'Condensation', 'Freezing', 'Evaporation', 'Deposition', 'C', 5],
  ]
  for (const [index, question] of questions.entries()) {
    await client.query(
      `INSERT INTO quiz_questions (id, "quizId", "questionText", "optionA", "optionB", "optionC", "optionD", "correctOption", points)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO UPDATE SET "questionText" = EXCLUDED."questionText"
       WHERE quiz_questions."quizId" = EXCLUDED."quizId"`,
      [QUESTION_IDS[index], QUIZ_ID, ...question],
    )
  }
  for (const [index, student] of studentsByClass['1st PUC'].entries()) {
    const score = 12 + (index % 9)
    const answers = JSON.stringify({ q1: 'B', q2: 'C', q3: 'B', q4: 'C' })
    await client.query(
      `INSERT INTO quiz_attempts (id, "institutionId", "quizId", "studentId", score, "answersJson", "submittedAt")
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (id) DO UPDATE SET score = EXCLUDED.score, "answersJson" = EXCLUDED."answersJson"
       WHERE quiz_attempts."institutionId" = EXCLUDED."institutionId"`,
      [`seed-sumit-quiz-attempt-${student.studentId}`, institutionId, QUIZ_ID, student.studentId, score, answers],
    )
  }

  for (const [index, student] of assignmentStudents.slice(0, 10).entries()) {
    await client.query(
      `INSERT INTO mentoring_records (id, "institutionId", "studentId", "mentorTeacherId", "sessionDate", "topicsDiscussed", "studentActionItems", "followUpDate", "isPrivateNote", "mentorNotes")
       VALUES ($1, $2, $3, $4, '2026-12-04T00:00:00Z', 'Study progress, science revision plan, and questions from the current unit.', 'Complete the weekly revision checklist.', '2026-12-18T00:00:00Z', false, 'Sample mentoring entry linked to the existing student.')
       ON CONFLICT (id) DO UPDATE SET "topicsDiscussed" = EXCLUDED."topicsDiscussed"
       WHERE mentoring_records."institutionId" = EXCLUDED."institutionId"`,
      [`seed-sumit-mentoring-${index + 1}-v1`, institutionId, student.studentId, teacher.id],
    )
  }

  await client.query(
    `INSERT INTO exam_schedules (id, "institutionId", "academicYearId", semester, title, "examType", "startDate", "endDate", "isPublished")
     VALUES ($1, $2, $3, 1, 'Science Internal Assessment 1 — Results Sample', 'INTERNAL', '2026-12-05T00:00:00Z', '2026-12-05T23:59:00Z', true)
     ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "isPublished" = true
     WHERE exam_schedules."institutionId" = EXCLUDED."institutionId"`,
    [EXAM_ID, institutionId, academicYear.id],
  )
  for (const [classIndex, className] of ['1st PUC', 'II PUC'].entries()) {
    for (const [index, student] of studentsByClass[className].entries()) {
      const internalMarks = 12 + (index % 9)
      const externalMarks = 55 + ((index * 3) % 36)
      const totalMarks = internalMarks + externalMarks
      await client.query(
        `INSERT INTO exam_results (id, "institutionId", "examScheduleId", "studentId", "subjectId", "internalMarks", "externalMarks", "totalMarks", "maxMarks", grade, "gradePoint", credits, "isPassed", "publishedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 120, $9, $10, 4, true, now())
         ON CONFLICT (id) DO UPDATE SET "internalMarks" = EXCLUDED."internalMarks", "externalMarks" = EXCLUDED."externalMarks", "totalMarks" = EXCLUDED."totalMarks"
         WHERE exam_results."institutionId" = EXCLUDED."institutionId"`,
        [`seed-sumit-result-${classIndex + 1}-${student.studentId}`, institutionId, EXAM_ID, student.studentId, SUBJECT_IDS[className], internalMarks, externalMarks, totalMarks, totalMarks >= 90 ? 'A' : totalMarks >= 75 ? 'B' : 'C', totalMarks >= 90 ? 9 : totalMarks >= 75 ? 8 : 7],
      )
    }
  }

  await client.query("COMMIT")
  return {
    institutionId,
    teacherId: teacher.id,
    department: 'Science',
    hodDepartment: 'Science',
    sampleFaculty: SAMPLE_FACULTY.length,
    sections: Object.fromEntries(Object.entries(sections).map(([name, row]) => [name, studentsByClass[name].length])),
    students: assignmentStudents.length,
    timetableSlots: timetableRows.length,
    attendance: assignmentStudents.length,
    assignments: ASSIGNMENT_IDS.length,
    submissions: assignmentStudents.length,
    materials: MATERIAL_IDS.length,
    quizzes: 1,
    quizQuestions: QUESTION_IDS.length,
    quizAttempts: studentsByClass['1st PUC'].length,
    internalAssessmentMarks: assignmentStudents.length,
    results: assignmentStudents.length,
    mentoringEntries: Math.min(10, assignmentStudents.length),
    facultyAttendanceEntries: attendancePayload.entries.length,
    facultyLeaveApprovals: 1,
    iaApprovals: HOD_IA_APPROVAL_IDS.length,
  }
}

async function removeSeed(client, context) {
  const { institution } = context
  const institutionId = institution.id
  const snapshots = await client.query(
    `SELECT record_type, record_id, previous_values FROM teacher_portal_seed_state
      WHERE seed_key = $1 AND "institutionId" = $2::uuid`,
    [SEED_KEY, institutionId],
  )

  await client.query(`DELETE FROM approval_requests WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, [HOD_LEAVE_ID, HOD_FACULTY_ATTENDANCE_ID, ...HOD_IA_APPROVAL_IDS]])

  await client.query(`DELETE FROM quiz_attempts WHERE "institutionId" = $1 AND "quizId" = $2`, [institutionId, QUIZ_ID])
  await client.query(`DELETE FROM quiz_questions WHERE "quizId" = $1`, [QUIZ_ID])
  await client.query(`DELETE FROM quizzes WHERE "institutionId" = $1 AND id = $2`, [institutionId, QUIZ_ID])
  await client.query(`DELETE FROM assignment_submissions WHERE "institutionId" = $1 AND "assignmentId" = ANY($2::text[])`, [institutionId, ASSIGNMENT_IDS])
  await client.query(`DELETE FROM assignments WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, ASSIGNMENT_IDS])
  await client.query(`DELETE FROM exam_results WHERE "institutionId" = $1 AND "examScheduleId" = $2`, [institutionId, EXAM_ID])
  await client.query(`DELETE FROM exam_schedules WHERE "institutionId" = $1 AND id = $2`, [institutionId, EXAM_ID])
  await client.query(`DELETE FROM assessment_records WHERE "institutionId" = $1 AND id LIKE 'seed-sumit-ia-%'`, [institutionId])
  await client.query(`DELETE FROM attendance_records WHERE "institutionId" = $1 AND id LIKE 'seed-sumit-attendance-%'`, [institutionId])
  await client.query(`DELETE FROM lms_course_materials WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, MATERIAL_IDS])
  await client.query(`DELETE FROM mentoring_records WHERE "institutionId" = $1 AND id LIKE 'seed-sumit-mentoring-%'`, [institutionId])
  await client.query(`DELETE FROM timetable_slots WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, SLOT_IDS])
  await client.query(`DELETE FROM timetable_slots WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, SAMPLE_FACULTY_SLOT_IDS])
  await client.query(`DELETE FROM subjects WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, Object.values(SUBJECT_IDS)])

  for (const snapshot of snapshots.rows) {
    const previous = snapshot.previous_values
    if (snapshot.record_type === 'teacher') {
      await client.query(`UPDATE teachers SET department = $1 WHERE id::text = $2 AND "institutionId" = $3`, [previous.department, snapshot.record_id, institutionId])
    } else if (snapshot.record_type === 'section') {
      await client.query(`UPDATE "Section" SET "classTeacherStaffId" = $1::uuid, "updatedAt" = now() WHERE id::text = $2 AND "institutionId" = $3::uuid`, [previous.classTeacherStaffId, snapshot.record_id, institutionId])
    } else if (snapshot.record_type === 'department') {
      await client.query(`UPDATE "Department" SET "hodStaffId" = $1::uuid, "updatedAt" = now() WHERE id::text = $2 AND "institutionId" = $3::uuid`, [previous.hodStaffId, snapshot.record_id, institutionId])
    } else if (snapshot.record_type === 'student') {
      await client.query(
        `UPDATE "Student" SET "currentClassId" = $1::uuid, "currentSectionId" = $2::uuid, "currentSemester" = $3, "currentSection" = $4, "updatedAt" = now()
          WHERE id::text = $5 AND "institutionId"::text = $6`,
        [previous.currentClassId, previous.currentSectionId, previous.currentSemester, previous.currentSection, snapshot.record_id, institutionId],
      )
    }
  }
  await client.query(`DELETE FROM teachers WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, SAMPLE_FACULTY.map((row) => row.id)])
  await client.query(`DELETE FROM users WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, SAMPLE_FACULTY.map((row) => row.userId)])
  await client.query(`DELETE FROM "Department" WHERE id = $1::uuid AND "institutionId" = $2::uuid`, [DEPARTMENT_ID, institutionId])
  await client.query(`DELETE FROM teacher_portal_seed_state WHERE seed_key = $1 AND "institutionId" = $2::uuid`, [SEED_KEY, institutionId])
  await client.query("COMMIT")
  return { removed: true, restoredSnapshots: snapshots.rowCount, institutionId }
}

async function main() {
  const mode = process.argv[2] || "--dry-run"
  if (!['--dry-run', '--apply', '--remove'].includes(mode)) {
    throw new Error("Usage: node scripts/seed-pra-gathi-teacher-portal.mjs [--dry-run|--apply|--remove]")
  }
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    const context = await loadContext(client)
    if (mode === '--dry-run') {
      await client.query("ROLLBACK")
      console.log(JSON.stringify({ mode, institution: context.institution, teacher: { employeeId: context.teacher.employeeId, email: context.teacher.email }, workspacesAfterApply: ["teacher", "class_teacher", "hod"], sections: Object.fromEntries(Object.entries(context.studentsByClass).map(([name, students]) => [name, students.length])), students: 103, timetableSlots: 10, sampleFaculty: SAMPLE_FACULTY.length, records: { attendance: 103, assignments: 2, submissions: 103, materials: 2, quizzes: 1, internalAssessmentMarks: 103, results: 103, mentoringEntries: 10, additionalFacultyLoadSlots: SAMPLE_FACULTY_SLOT_IDS.length, facultyAttendanceEntries: 1 + SAMPLE_FACULTY.length, pendingFacultyLeaveApprovals: 1, pendingIAApprovals: HOD_IA_APPROVAL_IDS.length } }, null, 2))
      return
    }
    if (mode === '--remove') {
      if (!await tableExists(client, 'teacher_portal_seed_state')) {
        throw new Error("No seed state exists; refusing to remove records without knowing which existing values to restore.")
      }
      console.log(JSON.stringify(await removeSeed(client, context), null, 2))
      return
    }
    console.log(JSON.stringify(await applySeed(client, context), null, 2))
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

async function tableExists(client, name) {
  const result = await client.query(`SELECT to_regclass($1) IS NOT NULL AS exists`, [`public.${name}`])
  return result.rows[0].exists
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}).finally(() => pool.end())

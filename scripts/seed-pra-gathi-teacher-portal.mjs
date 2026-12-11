import "dotenv/config"
import crypto from "node:crypto"
import pg from "pg"

const { Pool } = pg

const SEED_BATCH_ID = "pragathi-sumit-ay2026-27-v1"
const LEGACY_SEED_KEY = "pra-gathi-sumit-teacher-portal-v1"
const INSTITUTION_SLUG = "pra-gathi"
const TEACHER_EMAIL = "kumar494652@gmail.com"
const EMPLOYEE_ID = "FAC-7750"
const OTHER_TEACHER_EMPLOYEE_ID = "123"
const TARGET_YEAR = "2026-27"
const SCIENCE_DEPARTMENT_ID = "9b875080-8a24-4ea5-9b0d-b7f6a5723101"

const dbUrl = process.env.DATABASE_URL
if (!dbUrl) {
  throw new Error("DATABASE_URL is required (load it from .env or the environment).")
}

const pool = new Pool({
  connectionString: dbUrl,
  ssl: dbUrl.includes("localhost") || dbUrl.includes("127.0.0.1") ? false : { rejectUnauthorized: false },
})

function detUuid(ns, key) {
  const hash = crypto.createHash("sha256").update(`${SEED_BATCH_ID}:${ns}:${key}`).digest()
  hash[6] = (hash[6] & 0x0f) | 0x40
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.subarray(0, 16).toString("hex")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

function deterministicApprovalUuid(prefix, rawId) {
  const hash = crypto.createHash("sha256").update(`${prefix}:${rawId}`).digest()
  hash[6] = (hash[6] & 0x0f) | 0x40
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.subarray(0, 16).toString("hex")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

function resolveGrade(total, max) {
  if (total === null || max <= 0) return { grade: "-", gp: 0, passed: false }
  const pct = (total / max) * 100
  if (pct >= 91) return { grade: "A1", gp: 10, passed: true }
  if (pct >= 81) return { grade: "A2", gp: 9, passed: true }
  if (pct >= 71) return { grade: "B1", gp: 8, passed: true }
  if (pct >= 61) return { grade: "B2", gp: 7, passed: true }
  if (pct >= 51) return { grade: "C1", gp: 6, passed: true }
  if (pct >= 41) return { grade: "C2", gp: 5, passed: true }
  if (pct >= 35) return { grade: "D", gp: 4, passed: true }
  return { grade: "E", gp: 0, passed: false }
}

const IDS = {
  subjects: {
    phy1: detUuid("subject", "PHY-1PUC"),
    chm1: detUuid("subject", "CHM-1PUC"),
    mat1: detUuid("subject", "MAT-1PUC"),
    phy2: detUuid("subject", "PHY-2PUC"),
  },
  assignments: {
    phy1: detUuid("assignment", "phy1-nml"),
    chm1: detUuid("assignment", "chm1-vsepr"),
    phy2: detUuid("assignment", "phy2-emi"),
  },
  materials: [
    detUuid("lms", "phy1-u1"),
    detUuid("lms", "phy1-u2"),
    detUuid("lms", "chm1-u1"),
    detUuid("lms", "chm1-u2"),
    detUuid("lms", "phy2-u1"),
    detUuid("lms", "phy2-u2"),
  ],
  quizzes: {
    phy1: detUuid("quiz", "phy1-kinematics"),
    chm1: detUuid("quiz", "chm1-atomic"),
  },
  exams: {
    midterm: detUuid("exam", "midterm-nov-2026"),
    unit2: detUuid("exam", "unit2-dec-2026"),
  },
  iaApprovals: {
    phy1: `ia-${detUuid("subject", "PHY-1PUC")}-${encodeURIComponent("Internal Assessment 1 — Mechanics & Motion").replace(/%/g, "_")}`,
    chm1: `ia-${detUuid("subject", "CHM-1PUC")}-${encodeURIComponent("Internal Assessment 1 — Atomic Structure & Bonding").replace(/%/g, "_")}`,
    phy2: `ia-${detUuid("subject", "PHY-2PUC")}-${encodeURIComponent("Practical Lab Record & Viva Evaluation").replace(/%/g, "_")}`,
  },
}

async function tableExists(client, name) {
  const res = await client.query(`SELECT to_regclass($1) IS NOT NULL AS exists`, [`public.${name}`])
  return Boolean(res.rows[0]?.exists)
}

async function ensureBatchTables(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS teacher_portal_seed_batches (
      seed_batch_id text PRIMARY KEY,
      institution_id uuid NOT NULL,
      teacher_employee_id text NOT NULL,
      academic_year text NOT NULL,
      summary_json jsonb NOT NULL DEFAULT '{}'::jsonb,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `)
  await client.query(`
    CREATE TABLE IF NOT EXISTS teacher_portal_seed_records (
      seed_batch_id text NOT NULL,
      institution_id uuid NOT NULL,
      table_name text NOT NULL,
      record_id text NOT NULL,
      action text NOT NULL CHECK (action IN ('INSERT', 'UPDATE_SNAPSHOT')),
      previous_values jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (seed_batch_id, table_name, record_id)
    )
  `)
}

async function trackInsert(client, institutionId, tableName, recordId) {
  await client.query(
    `INSERT INTO teacher_portal_seed_records (seed_batch_id, institution_id, table_name, record_id, action, previous_values)
     VALUES ($1, $2::uuid, $3, $4, 'INSERT', '{}'::jsonb)
     ON CONFLICT (seed_batch_id, table_name, record_id) DO NOTHING`,
    [SEED_BATCH_ID, institutionId, tableName, String(recordId)],
  )
}

async function trackInsertBatch(client, institutionId, tableName, recordIds) {
  if (!recordIds || recordIds.length === 0) return
  await client.query(
    `INSERT INTO teacher_portal_seed_records (seed_batch_id, institution_id, table_name, record_id, action, previous_values)
     SELECT $1, $2::uuid, $3, rid, 'INSERT', '{}'::jsonb
       FROM unnest($4::text[]) AS rid
     ON CONFLICT (seed_batch_id, table_name, record_id) DO NOTHING`,
    [SEED_BATCH_ID, institutionId, tableName, recordIds.map(String)],
  )
}

async function trackSnapshot(client, institutionId, tableName, recordId, previousValues) {
  await client.query(
    `INSERT INTO teacher_portal_seed_records (seed_batch_id, institution_id, table_name, record_id, action, previous_values)
     VALUES ($1, $2::uuid, $3, $4, 'UPDATE_SNAPSHOT', $5::jsonb)
     ON CONFLICT (seed_batch_id, table_name, record_id) DO NOTHING`,
    [SEED_BATCH_ID, institutionId, tableName, String(recordId), JSON.stringify(previousValues)],
  )
}

async function loadContext(client) {
  const instRes = await client.query(
    `SELECT id::text, name, slug FROM institutions WHERE slug = $1`,
    [INSTITUTION_SLUG],
  )
  if (instRes.rowCount !== 1) {
    throw new Error(`Expected one institution with slug '${INSTITUTION_SLUG}'.`)
  }
  const institution = instRes.rows[0]

  const sumitRes = await client.query(
    `SELECT t.id::text, t."userId"::text, t."employeeId", t.department, t.designation,
            u.email, COALESCE(u."fullName", u.name) AS "fullName"
       FROM teachers t
       JOIN users u ON u.id::text = t."userId"::text
      WHERE t."institutionId" = $1 AND lower(u.email) = lower($2) AND t."employeeId" = $3`,
    [institution.id, TEACHER_EMAIL, EMPLOYEE_ID],
  )
  if (sumitRes.rowCount !== 1) {
    throw new Error(`Expected Sumit Kumar (${EMPLOYEE_ID} / ${TEACHER_EMAIL}) in ${INSTITUTION_SLUG}.`)
  }
  const teacher = sumitRes.rows[0]

  const otherTeacherRes = await client.query(
    `SELECT t.id::text, t."userId"::text, t."employeeId", t.department, t.designation,
            COALESCE(u."fullName", u.name) AS "fullName"
       FROM teachers t
       JOIN users u ON u.id::text = t."userId"::text
      WHERE t."institutionId" = $1 AND t."employeeId" = $2`,
    [institution.id, OTHER_TEACHER_EMPLOYEE_ID],
  )
  const otherTeacher = otherTeacherRes.rows[0] || null

  const yearRes = await client.query(
    `SELECT id::text, name, "startDate", "endDate" FROM academic_years WHERE "institutionId" = $1 AND name = $2`,
    [institution.id, TARGET_YEAR],
  )
  if (yearRes.rowCount !== 1) {
    throw new Error(`Expected academic year '${TARGET_YEAR}' for ${INSTITUTION_SLUG}.`)
  }
  const academicYear = yearRes.rows[0]

  const deptRes = await client.query(
    `SELECT id::text, name, code, "hodStaffId"::text AS "hodStaffId"
       FROM "Department"
      WHERE "institutionId" = $1::uuid AND id = $2::uuid`,
    [institution.id, SCIENCE_DEPARTMENT_ID],
  )
  if (deptRes.rowCount !== 1) {
    throw new Error(`Science department ${SCIENCE_DEPARTMENT_ID} not found in ${INSTITUTION_SLUG}.`)
  }
  const department = deptRes.rows[0]

  const sectionsRes = await client.query(
    `SELECT s.id::text AS "sectionId", s.name AS "sectionName", s."classTeacherStaffId"::text AS "classTeacherStaffId",
            c.id::text AS "classId", c.name AS "className", c."courseId"::text AS "courseId"
       FROM "Section" s
       JOIN "Class" c ON c.id = s."classId"
      WHERE s."institutionId" = $1::uuid
        AND c."institutionId" = $1::uuid
        AND c."academicYearId" = $2::uuid
        AND s.status = 'ACTIVE'
        AND c."isActive" = true
        AND c.name IN ('1st PUC', 'II PUC')
        AND s.name = 'Section A'
      ORDER BY c.name`,
    [institution.id, academicYear.id],
  )
  if (sectionsRes.rowCount !== 2) {
    throw new Error(`Expected active Section A for 1st PUC and II PUC in ${TARGET_YEAR}.`)
  }
  const sections = Object.fromEntries(sectionsRes.rows.map((r) => [r.className, r]))

  // Real students (existing rows only) grouped by semester 1 (1st PUC) & semester 2 (II PUC)
  const studentsRes = await client.query(
    `SELECT s.id::text AS "studentId", s."fullName", s."rollNumber", s."admissionNumber",
            s."currentSemester", s."currentSection", s."userId"::text AS "userId",
            s."currentClassId"::text AS "currentClassId",
            s."currentSectionId"::text AS "currentSectionId",
            s."currentCourseId"::text AS "currentCourseId",
            s."currentAcademicYearId"::text AS "currentAcademicYearId",
            s.phone, s."emergencyContact",
            e.id::text AS "enrollmentId",
            e."courseId"::text AS "enrollmentCourseId"
       FROM "Student" s
       LEFT JOIN LATERAL (
         SELECT id, "courseId" FROM enrollments en
          WHERE en."studentId" = s.id::text
            AND en."institutionId" = s."institutionId"
            AND en.status = 'ACTIVE'
          ORDER BY en."enrolledDate" DESC
          LIMIT 1
       ) e ON true
      WHERE s."institutionId" = $1
        AND s.status = 'ACTIVE'
        AND s."currentSemester" IN (1, 2)
        AND upper(COALESCE(s."currentSection", 'A')) = 'A'
      ORDER BY s."currentSemester" ASC, s."rollNumber" ASC NULLS LAST, s."fullName" ASC`,
    [institution.id],
  )

  const studentsByClass = { "1st PUC": [], "II PUC": [] }
  for (const row of studentsRes.rows) {
    const key = Number(row.currentSemester) === 2 || row.enrollmentCourseId === sections["II PUC"].courseId ? "II PUC" : "1st PUC"
    studentsByClass[key].push(row)
  }

  return { institution, teacher, otherTeacher, academicYear, department, sections, studentsByClass }
}

async function cleanupLegacyV1Seed(client, institutionId) {
  if (!(await tableExists(client, "teacher_portal_seed_state"))) {
    return { cleanedLegacy: false }
  }
  const hasLegacy = await client.query(
    `SELECT count(*)::int AS c FROM teacher_portal_seed_state WHERE seed_key = $1 AND "institutionId" = $2::uuid`,
    [LEGACY_SEED_KEY, institutionId],
  )
  const hasFakeFaculty = await client.query(
    `SELECT count(*)::int AS c FROM teachers WHERE "institutionId" = $1 AND "employeeId" IN ('SAMPLE-SCI-01', 'SAMPLE-SCI-02')`,
    [institutionId],
  )
  if ((hasLegacy.rows[0]?.c || 0) === 0 && (hasFakeFaculty.rows[0]?.c || 0) === 0) {
    return { cleanedLegacy: false }
  }

  const LEGACY_QUIZ_ID = "seed-sumit-science-quiz-v1"
  const LEGACY_ASSIGNMENTS = ["seed-sumit-assignment-1puc-v1", "seed-sumit-assignment-2puc-v1"]
  const LEGACY_MATERIALS = ["seed-sumit-material-1puc-v1", "seed-sumit-material-2puc-v1"]
  const LEGACY_EXAM_ID = "seed-sumit-science-internal-results-v1"
  const LEGACY_SUBJECTS = ["seed-sumit-science-1puc-v1", "seed-sumit-science-2puc-v1"]
  const LEGACY_SLOTS = [
    "seed-sumit-slot-mon-1puc-v1", "seed-sumit-slot-tue-1puc-v1", "seed-sumit-slot-wed-1puc-v1",
    "seed-sumit-slot-thu-1puc-v1", "seed-sumit-slot-fri-1puc-v1",
    "seed-sumit-slot-mon-2puc-v1", "seed-sumit-slot-tue-2puc-v1", "seed-sumit-slot-wed-2puc-v1",
    "seed-sumit-slot-thu-2puc-v1", "seed-sumit-slot-fri-2puc-v1",
    "seed-hod-slot-sample-sci-01-monday-v1", "seed-hod-slot-sample-sci-01-wednesday-v1", "seed-hod-slot-sample-sci-01-friday-v1",
    "seed-hod-slot-sample-sci-02-tuesday-v1", "seed-hod-slot-sample-sci-02-wednesday-v1", "seed-hod-slot-sample-sci-02-thursday-v1",
  ]
  const LEGACY_APPROVALS = ["seed-hod-leave-approval-v1", "seed-hod-faculty-attendance-v1", "seed-hod-ia-approval-1puc-v1", "seed-hod-ia-approval-2puc-v1"]
  const LEGACY_FAKE_TEACHERS = ["57338b86-c97b-42d4-8c49-770c06a73711", "5d1a8ccb-625a-4ed2-958d-dc83d740a22f"]
  const LEGACY_FAKE_USERS = ["e5172879-167c-4b95-a022-506c53cfd511", "91c2462d-f389-41d9-9e50-1ce6b31d6c72"]

  await client.query(`DELETE FROM approval_requests WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, LEGACY_APPROVALS])
  await client.query(`DELETE FROM quiz_attempts WHERE "institutionId" = $1 AND "quizId" = $2`, [institutionId, LEGACY_QUIZ_ID])
  await client.query(`DELETE FROM quiz_questions WHERE "quizId" = $1`, [LEGACY_QUIZ_ID])
  await client.query(`DELETE FROM quizzes WHERE "institutionId" = $1 AND id = $2`, [institutionId, LEGACY_QUIZ_ID])
  await client.query(`DELETE FROM assignment_submissions WHERE "institutionId" = $1 AND "assignmentId" = ANY($2::text[])`, [institutionId, LEGACY_ASSIGNMENTS])
  await client.query(`DELETE FROM assignments WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, LEGACY_ASSIGNMENTS])
  await client.query(`DELETE FROM exam_results WHERE "institutionId" = $1 AND "examScheduleId" = $2`, [institutionId, LEGACY_EXAM_ID])
  await client.query(`DELETE FROM exam_schedules WHERE "institutionId" = $1 AND id = $2`, [institutionId, LEGACY_EXAM_ID])
  await client.query(`DELETE FROM assessment_records WHERE "institutionId" = $1 AND id LIKE 'seed-sumit-ia-%'`, [institutionId])
  await client.query(`DELETE FROM attendance_records WHERE "institutionId" = $1 AND id LIKE 'seed-sumit-attendance-%'`, [institutionId])
  await client.query(`DELETE FROM lms_course_materials WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, LEGACY_MATERIALS])
  await client.query(`DELETE FROM mentoring_records WHERE "institutionId" = $1 AND id LIKE 'seed-sumit-mentoring-%'`, [institutionId])
  await client.query(`DELETE FROM timetable_slots WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, LEGACY_SLOTS])
  await client.query(`DELETE FROM subjects WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, LEGACY_SUBJECTS])

  const snapshots = await client.query(
    `SELECT record_type, record_id, previous_values FROM teacher_portal_seed_state
      WHERE seed_key = $1 AND "institutionId" = $2::uuid`,
    [LEGACY_SEED_KEY, institutionId],
  )
  const legacyStuSnaps = []
  for (const snap of snapshots.rows) {
    const prev = snap.previous_values || {}
    if (snap.record_type === "teacher") {
      await client.query(`UPDATE teachers SET department = $1 WHERE id::text = $2 AND "institutionId" = $3`, [prev.department, snap.record_id, institutionId])
    } else if (snap.record_type === "section") {
      await client.query(`UPDATE "Section" SET "classTeacherStaffId" = $1::uuid, "updatedAt" = now() WHERE id::text = $2 AND "institutionId" = $3::uuid`, [prev.classTeacherStaffId, snap.record_id, institutionId])
    } else if (snap.record_type === "department") {
      await client.query(`UPDATE "Department" SET "hodStaffId" = $1::uuid, "updatedAt" = now() WHERE id::text = $2 AND "institutionId" = $3::uuid`, [prev.hodStaffId, snap.record_id, institutionId])
    } else if (snap.record_type === "student") {
      legacyStuSnaps.push({
        id: snap.record_id,
        currentClassId: prev.currentClassId || null,
        currentSectionId: prev.currentSectionId || null,
        currentSemester: prev.currentSemester ?? 1,
        currentSection: prev.currentSection || "A",
      })
    }
  }
  if (legacyStuSnaps.length > 0) {
    await client.query(
      `UPDATE "Student" s
          SET "currentClassId" = r."currentClassId"::uuid,
              "currentSectionId" = r."currentSectionId"::uuid,
              "currentSemester" = r."currentSemester",
              "currentSection" = r."currentSection",
              "updatedAt" = now()
         FROM jsonb_to_recordset($1::jsonb) AS r(id text, "currentClassId" text, "currentSectionId" text, "currentSemester" integer, "currentSection" text)
        WHERE s.id::text = r.id AND s."institutionId"::text = $2`,
      [JSON.stringify(legacyStuSnaps), institutionId],
    )
  }

  await client.query(`DELETE FROM teachers WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, LEGACY_FAKE_TEACHERS])
  await client.query(`DELETE FROM users WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, LEGACY_FAKE_USERS])
  await client.query(`DELETE FROM teacher_portal_seed_state WHERE seed_key = $1 AND "institutionId" = $2::uuid`, [LEGACY_SEED_KEY, institutionId])
  return { cleanedLegacy: true, restoredLegacySnapshots: snapshots.rowCount }
}

async function applySeed(client, ctx) {
  const institutionId = ctx.institution.id
  const teacher = ctx.teacher
  const otherTeacher = ctx.otherTeacher
  const academicYear = ctx.academicYear
  const sections = ctx.sections
  const legacyCleanup = await cleanupLegacyV1Seed(client, institutionId)

  await ensureBatchTables(client)

  // Refresh teacher & department state after any legacy snapshot restore
  const freshTeacherDept = (await client.query(`SELECT department FROM teachers WHERE id::text = $1 AND "institutionId" = $2`, [teacher.id, institutionId])).rows[0]?.department
  const freshDeptHod = (await client.query(`SELECT "hodStaffId"::text AS "hodStaffId" FROM "Department" WHERE id = $1::uuid`, [ctx.department.id])).rows[0]?.hodStaffId
  const freshSectionCt = (await client.query(`SELECT "classTeacherStaffId"::text AS "classTeacherStaffId" FROM "Section" WHERE id = $1::uuid`, [sections["1st PUC"].sectionId])).rows[0]?.classTeacherStaffId

  if (freshDeptHod && freshDeptHod !== teacher.id) {
    throw new Error(`Science department already has another HoD (${freshDeptHod}); refusing to replace.`)
  }
  if (freshSectionCt && freshSectionCt !== teacher.id) {
    throw new Error(`1st PUC Section A already has another Class Teacher (${freshSectionCt}); refusing to replace.`)
  }

  await trackSnapshot(client, institutionId, "teachers", teacher.id, { department: freshTeacherDept })
  await trackSnapshot(client, institutionId, "Department", ctx.department.id, { hodStaffId: freshDeptHod })
  await trackSnapshot(client, institutionId, "Section", sections["1st PUC"].sectionId, { classTeacherStaffId: freshSectionCt })

  await client.query(`UPDATE teachers SET department = 'Science' WHERE id::text = $1 AND "institutionId" = $2`, [teacher.id, institutionId])
  await client.query(
    `UPDATE "Department" SET "hodStaffId" = $1::uuid, "updatedAt" = now()
      WHERE id = $2::uuid AND "institutionId" = $3::uuid AND ("hodStaffId" IS NULL OR "hodStaffId" = $1::uuid)`,
    [teacher.id, ctx.department.id, institutionId],
  )
  await client.query(
    `UPDATE "Section" SET "classTeacherStaffId" = $1::uuid, "updatedAt" = now()
      WHERE id = $2::uuid AND "institutionId" = $3::uuid AND ("classTeacherStaffId" IS NULL OR "classTeacherStaffId" = $1::uuid)`,
    [teacher.id, sections["1st PUC"].sectionId, institutionId],
  )

  // Re-fetch real students and ensure missing enrollments / section links are filled cleanly & snapshot-tracked
  const studentsRes = await client.query(
    `SELECT s.id::text AS "studentId", s."fullName", s."firstName", s."lastName", s."rollNumber",
            s."admissionNumber", s."currentSemester", s."currentSection", s."userId"::text AS "userId",
            s."currentClassId"::text AS "currentClassId", s."currentSectionId"::text AS "currentSectionId",
            s."currentCourseId"::text AS "currentCourseId", s."currentAcademicYearId"::text AS "currentAcademicYearId",
            s.phone,
            e.id::text AS "enrollmentId",
            e."courseId"::text AS "enrollmentCourseId"
       FROM "Student" s
       LEFT JOIN LATERAL (
         SELECT id, "courseId" FROM enrollments en
          WHERE en."studentId" = s.id::text AND en."institutionId" = s."institutionId" AND en.status = 'ACTIVE'
          ORDER BY en."enrolledDate" DESC LIMIT 1
       ) e ON true
      WHERE s."institutionId" = $1 AND s.status = 'ACTIVE' AND s."currentSemester" IN (1, 2)
        AND upper(COALESCE(s."currentSection", 'A')) = 'A'
      ORDER BY s."currentSemester" ASC, s."rollNumber" ASC NULLS LAST, s."fullName" ASC`,
    [institutionId],
  )

  const puc1Students = []
  const puc2Students = []
  const stuUpdates = []
  const newEnrollments = []

  for (const s of studentsRes.rows) {
    const isPuc2 = Number(s.currentSemester) === 2 || s.enrollmentCourseId === sections["II PUC"].courseId
    const className = isPuc2 ? "II PUC" : "1st PUC"
    const targetSem = isPuc2 ? 2 : 1
    const sec = sections[className]
    let enrollmentId = s.enrollmentId

    if (!s.currentClassId || !s.currentSectionId || !s.currentCourseId || !s.currentAcademicYearId || Number(s.currentSemester) !== targetSem) {
      stuUpdates.push({
        id: s.studentId,
        classId: sec.classId,
        sectionId: sec.sectionId,
        courseId: sec.courseId,
        targetSem,
        prev: {
          currentClassId: s.currentClassId,
          currentSectionId: s.currentSectionId,
          currentCourseId: s.currentCourseId,
          currentAcademicYearId: s.currentAcademicYearId,
          currentSemester: s.currentSemester,
        },
      })
    }

    if (!enrollmentId) {
      enrollmentId = detUuid("enrollment", s.studentId)
      newEnrollments.push({
        id: enrollmentId,
        studentId: s.studentId,
        courseId: sec.courseId,
        semester: targetSem,
      })
    }

    const enriched = { ...s, currentSemester: targetSem, enrollmentId, className }
    if (className === "1st PUC") puc1Students.push(enriched)
    else puc2Students.push(enriched)
  }

  if (stuUpdates.length > 0) {
    await client.query(
      `INSERT INTO teacher_portal_seed_records (seed_batch_id, institution_id, table_name, record_id, action, previous_values)
       SELECT $1, $2::uuid, 'Student', r.id, 'UPDATE_SNAPSHOT', r.prev
         FROM jsonb_to_recordset($3::jsonb) AS r(id text, prev jsonb)
       ON CONFLICT (seed_batch_id, table_name, record_id) DO NOTHING`,
      [SEED_BATCH_ID, institutionId, JSON.stringify(stuUpdates.map((u) => ({ id: u.id, prev: u.prev })))],
    )
    await client.query(
      `UPDATE "Student" s
          SET "currentClassId" = COALESCE(s."currentClassId", r."classId"::uuid),
              "currentSectionId" = COALESCE(s."currentSectionId", r."sectionId"::uuid),
              "currentCourseId" = COALESCE(s."currentCourseId", r."courseId"::uuid),
              "currentAcademicYearId" = COALESCE(s."currentAcademicYearId", $1::uuid),
              "currentSemester" = r."targetSem",
              "updatedAt" = now()
         FROM jsonb_to_recordset($2::jsonb) AS r(id text, "classId" text, "sectionId" text, "courseId" text, "targetSem" integer)
        WHERE s.id::text = r.id AND s."institutionId" = $3`,
      [academicYear.id, JSON.stringify(stuUpdates), institutionId],
    )
  }

  if (newEnrollments.length > 0) {
    await client.query(
      `INSERT INTO enrollments (id, "institutionId", "studentId", "academicYearId", "courseId", semester, section, status, "enrolledDate", "isPrimary")
       SELECT r.id, $1, r."studentId", $2, r."courseId", r.semester, 'A', 'ACTIVE', now(), true
         FROM jsonb_to_recordset($3::jsonb) AS r(id text, "studentId" text, "courseId" text, semester integer)
       ON CONFLICT (id) DO NOTHING`,
      [institutionId, academicYear.id, JSON.stringify(newEnrollments)],
    )
    await trackInsertBatch(client, institutionId, "enrollments", newEnrollments.map((e) => e.id))
  }

  // 1. Subjects (1st PUC PCMB: Physics, Chemistry, Mathematics; II PUC PCMB: Physics)
  const subjectDefs = [
    { id: IDS.subjects.phy1, courseId: sections["1st PUC"].courseId, code: "PHY-1PUC", name: "Physics", semester: 1, credits: 4, deptId: ctx.department.id, hours: 5, desc: "1st PUC Physics — Mechanics, Thermodynamics, and Waves." },
    { id: IDS.subjects.chm1, courseId: sections["1st PUC"].courseId, code: "CHM-1PUC", name: "Chemistry", semester: 1, credits: 4, deptId: ctx.department.id, hours: 5, desc: "1st PUC Chemistry — Atomic Structure, Chemical Bonding, and Equilibrium." },
    { id: IDS.subjects.mat1, courseId: sections["1st PUC"].courseId, code: "MAT-1PUC", name: "Mathematics", semester: 1, credits: 4, deptId: null, hours: 5, desc: "1st PUC Mathematics — Trigonometry, Calculus, and Coordinate Geometry." },
    { id: IDS.subjects.phy2, courseId: sections["II PUC"].courseId, code: "PHY-2PUC", name: "Physics", semester: 2, credits: 4, deptId: ctx.department.id, hours: 5, desc: "II PUC Physics — Electrostatics, Current Electricity, and Electromagnetism." },
  ]
  for (const sub of subjectDefs) {
    // Check if an unrelated subject already holds this code
    const colCheck = await client.query(`SELECT id FROM subjects WHERE "institutionId" = $1 AND code = $2`, [institutionId, sub.code])
    if (colCheck.rowCount > 0 && colCheck.rows[0].id !== sub.id) {
      sub.id = colCheck.rows[0].id
    } else {
      await client.query(
        `INSERT INTO subjects (id, "institutionId", "courseId", code, name, semester, credits, "isElective", "departmentId", type, "hoursPerWeek", description, status, "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, false, $8::uuid, 'CORE_THEORY', $9, $10, 'ACTIVE', now(), now())
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, "updatedAt" = now()`,
        [sub.id, institutionId, sub.courseId, sub.code, sub.name, sub.semester, sub.credits, sub.deptId, sub.hours, sub.desc],
      )
      await trackInsert(client, institutionId, "subjects", sub.id)
    }
  }

  // 2. Timetable Slots (Mon–Sat, covering today Thursday 2026-12-10 cleanly)
  const slotDefs = [
    // Sumit Kumar — Physics 1st PUC (Mon, Tue, Thu, Fri 09:00-09:45)
    { key: "sumit-phy1-mon", day: "MONDAY", start: "09:00", end: "09:45", sec: sections["1st PUC"], sem: 1, subId: IDS.subjects.phy1, tId: teacher.id, room: "PUC Block - Room 101" },
    { key: "sumit-phy1-tue", day: "TUESDAY", start: "09:00", end: "09:45", sec: sections["1st PUC"], sem: 1, subId: IDS.subjects.phy1, tId: teacher.id, room: "PUC Block - Room 101" },
    { key: "sumit-phy1-thu", day: "THURSDAY", start: "09:00", end: "09:45", sec: sections["1st PUC"], sem: 1, subId: IDS.subjects.phy1, tId: teacher.id, room: "PUC Block - Room 101" },
    { key: "sumit-phy1-fri", day: "FRIDAY", start: "09:00", end: "09:45", sec: sections["1st PUC"], sem: 1, subId: IDS.subjects.phy1, tId: teacher.id, room: "PUC Block - Room 101" },
    // Sumit Kumar — Chemistry 1st PUC (Mon, Wed, Thu, Sat 11:00-11:45)
    { key: "sumit-chm1-mon", day: "MONDAY", start: "11:00", end: "11:45", sec: sections["1st PUC"], sem: 1, subId: IDS.subjects.chm1, tId: teacher.id, room: "Chemistry Lab - 1" },
    { key: "sumit-chm1-wed", day: "WEDNESDAY", start: "11:00", end: "11:45", sec: sections["1st PUC"], sem: 1, subId: IDS.subjects.chm1, tId: teacher.id, room: "PUC Block - Room 101" },
    { key: "sumit-chm1-thu", day: "THURSDAY", start: "11:00", end: "11:45", sec: sections["1st PUC"], sem: 1, subId: IDS.subjects.chm1, tId: teacher.id, room: "PUC Block - Room 101" },
    { key: "sumit-chm1-sat", day: "SATURDAY", start: "10:00", end: "10:45", sec: sections["1st PUC"], sem: 1, subId: IDS.subjects.chm1, tId: teacher.id, room: "Chemistry Lab - 1" },
    // Sumit Kumar — Physics II PUC (Tue, Wed, Thu, Fri 10:00-10:45)
    { key: "sumit-phy2-tue", day: "TUESDAY", start: "10:00", end: "10:45", sec: sections["II PUC"], sem: 2, subId: IDS.subjects.phy2, tId: teacher.id, room: "PUC Block - Room 202" },
    { key: "sumit-phy2-wed", day: "WEDNESDAY", start: "10:00", end: "10:45", sec: sections["II PUC"], sem: 2, subId: IDS.subjects.phy2, tId: teacher.id, room: "Physics Lab - 2" },
    { key: "sumit-phy2-thu", day: "THURSDAY", start: "10:00", end: "10:45", sec: sections["II PUC"], sem: 2, subId: IDS.subjects.phy2, tId: teacher.id, room: "PUC Block - Room 202" },
    { key: "sumit-phy2-fri", day: "FRIDAY", start: "10:00", end: "10:45", sec: sections["II PUC"], sem: 2, subId: IDS.subjects.phy2, tId: teacher.id, room: "PUC Block - Room 202" },
  ]
  if (otherTeacher) {
    for (const day of ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"]) {
      slotDefs.push({
        key: `vidhya-mat1-${day.toLowerCase()}`,
        day,
        start: "12:00",
        end: "12:45",
        sec: sections["1st PUC"],
        sem: 1,
        subId: IDS.subjects.mat1,
        tId: otherTeacher.id,
        room: "PUC Block - Room 101",
      })
    }
  }
  for (const slot of slotDefs) {
    const slotId = detUuid("slot", slot.key)
    await client.query(
      `INSERT INTO timetable_slots (id, "institutionId", "courseId", semester, section, "subjectId", "teacherId", "dayOfWeek", "startTime", "endTime", "roomNumber", "academicYearId", "sectionId", status, remarks)
       VALUES ($1, $2, $3, $4, 'A', $5, $6, $7::"DayOfWeek", $8, $9, $10, $11::uuid, $12::uuid, 'ACTIVE', 'Academic Year 2026-27 regular timetable')
       ON CONFLICT (id) DO UPDATE SET "teacherId" = EXCLUDED."teacherId", "subjectId" = EXCLUDED."subjectId", "roomNumber" = EXCLUDED."roomNumber", "updatedAt" = now()`,
      [slotId, institutionId, slot.sec.courseId, slot.sem, slot.subId, slot.tId, slot.day, slot.start, slot.end, slot.room, academicYear.id, slot.sec.sectionId],
    )
    await trackInsert(client, institutionId, "timetable_slots", slotId)
  }

  // 3. Attendance Records (10 dates across Nov-Dec 2026 so defaulters <75% and borderline 75-82% appear naturally!)
  // Reserve primary user-linked students so they stay healthy (~90%), and select 5 non-user-linked 1st PUC students for <75% attendance alerts.
  const attDates = [
    "2026-11-24", "2026-11-26", "2026-11-28", "2026-12-01", "2026-12-02",
    "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-08", "2026-12-09",
  ]
  const defaulterPool = puc1Students.filter((s) => !s.userId).slice(-9, -4).map((s) => s.studentId)
  const borderlinePool = puc1Students.filter((s) => !s.userId).slice(-4).map((s) => s.studentId)
  const defaulterSet = new Set(defaulterPool)
  const borderlineSet = new Set(borderlinePool)

  // Track attendance dates via bulk arrays per day for speed
  for (const [dIdx, isoDate] of attDates.entries()) {
    const isPhy = dIdx % 2 === 0
    const tsIso = `${isoDate}T09:15:00Z`

    // 1st PUC Section A (Physics / Chemistry)
    const sub1 = isPhy ? IDS.subjects.phy1 : IDS.subjects.chm1
    const sub2 = IDS.subjects.phy2
    const rows1 = puc1Students.map((st, idx) => {
      let status = "PRESENT"
      let remark = "Attended lecture session"
      if (defaulterSet.has(st.studentId)) {
        // 60% present -> 4 absences out of 10 dates
        if (dIdx === 1 || dIdx === 3 || dIdx === 6 || dIdx === 8) {
          status = "ABSENT"
          remark = "Absent without prior leave intimation"
        }
      } else if (borderlineSet.has(st.studentId)) {
        // 80% present -> 2 absences out of 10 dates
        if (dIdx === 2 || dIdx === 7) {
          status = "ABSENT"
          remark = "Missed period"
        }
      } else if ((idx + dIdx) % 19 === 0) {
        status = "ABSENT"
        remark = "Absent with parent note"
      } else if ((idx + dIdx) % 23 === 0) {
        status = "LATE"
        remark = "Arrived 10 minutes after bell"
      }
      return {
        id: detUuid("att", `1puc-${isoDate}-${st.studentId}`),
        studentId: st.studentId,
        enrollmentId: st.enrollmentId,
        subjectId: sub1,
        status,
        remark,
      }
    })

    const rows2 = puc2Students.map((st, idx) => {
      let status = "PRESENT"
      let remark = "Attended II PUC session"
      if ((idx + dIdx) % 14 === 0) {
        status = "ABSENT"
        remark = "Absent during period"
      } else if ((idx + dIdx) % 29 === 0) {
        status = "LATE"
        remark = "Arrived shortly after roll call"
      }
      return {
        id: detUuid("att", `2puc-${isoDate}-${st.studentId}`),
        studentId: st.studentId,
        enrollmentId: st.enrollmentId,
        subjectId: sub2,
        status,
        remark,
      }
    })

    const allAttRows = [...rows1, ...rows2]
    await client.query(
      `INSERT INTO attendance_records (id, "institutionId", "studentId", "enrollmentId", "subjectId", date, status, remarks)
       SELECT r.id, $1, r."studentId", r."enrollmentId", r."subjectId", $2::timestamp, r.status, r.remarks
         FROM jsonb_to_recordset($3::jsonb) AS r(id text, "studentId" text, "enrollmentId" text, "subjectId" text, status text, remarks text)
       ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, remarks = EXCLUDED.remarks`,
      [institutionId, tsIso, JSON.stringify(allAttRows)],
    )
    await trackInsertBatch(client, institutionId, "attendance_records", allAttRows.map((r) => r.id))
  }

  // 4. Assignments, Meta, & Realistic Mixed Submissions
  const asgDefs = [
    {
      id: IDS.assignments.phy1,
      subjectId: IDS.subjects.phy1,
      classId: sections["1st PUC"].courseId,
      className: "1st PUC PCMB",
      sectionId: "sec-10a",
      unit: "Unit 2: Laws of Motion",
      title: "Newton's Laws & Free-Body Diagram Problem Set",
      description: "Solve all 10 conceptual and numerical problems on inclined planes, pulley tension, and limiting friction. Show complete free-body diagrams.",
      dueDate: "2026-12-18T23:59:00Z",
      maxMarks: 20,
      students: puc1Students,
    },
    {
      id: IDS.assignments.chm1,
      subjectId: IDS.subjects.chm1,
      classId: sections["1st PUC"].courseId,
      className: "1st PUC PCMB",
      sectionId: "sec-10a",
      unit: "Unit 3: Chemical Bonding",
      title: "Chemical Bonding & VSEPR Geometry Worksheet",
      description: "Draw Lewis structures, determine hybridization, and predict bond angles using VSEPR theory for the assigned polyatomic species.",
      dueDate: "2026-12-15T23:59:00Z",
      maxMarks: 20,
      students: puc1Students,
    },
    {
      id: IDS.assignments.phy2,
      subjectId: IDS.subjects.phy2,
      classId: sections["II PUC"].courseId,
      className: "II PUC PCMB",
      sectionId: "sec-11a",
      unit: "Unit 4: Electromagnetic Induction",
      title: "Faraday's Laws & Lenz's Law Numericals",
      description: "Compute induced EMF, motional EMF, and self-inductance values for the six circuit problems covered in Unit 4.",
      dueDate: "2026-12-20T23:59:00Z",
      maxMarks: 25,
      students: puc2Students,
    },
  ]

  for (const [aIdx, asg] of asgDefs.entries()) {
    await client.query(
      `INSERT INTO assignments (id, "institutionId", "subjectId", title, description, "dueDate", "totalPoints", "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6::timestamp, $7, now() - interval '6 days')
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, "dueDate" = EXCLUDED."dueDate"`,
      [asg.id, institutionId, asg.subjectId, asg.title, asg.description, asg.dueDate, asg.maxMarks],
    )
    await trackInsert(client, institutionId, "assignments", asg.id)

    const metaId = detUuid("asg-meta", asg.id)
    await client.query(
      `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status)
       VALUES ($1, $2, $3, 'ASSIGNMENT_META', $4, $5, 'APPROVED')
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "requestedDataJson" = EXCLUDED."requestedDataJson"`,
      [metaId, institutionId, teacher.userId, asg.title, JSON.stringify({
        assignmentId: asg.id,
        classId: asg.classId,
        className: asg.className,
        sectionId: asg.sectionId,
        section: "A",
        unit: asg.unit,
        allowLateSubmission: true,
        status: "published",
        teacherId: teacher.id,
      })],
    )
    await trackInsert(client, institutionId, "approval_requests", metaId)

    // First 60% GRADED, next 30% SUBMITTED (waiting grading), remaining 10% not submitted yet
    const subs = []
    for (const [sIdx, st] of asg.students.entries()) {
      const mod = sIdx % 10
      if (mod === 9) continue // 10% pending student turn-in
      const isGraded = mod < 6
      const subId = detUuid("asg-sub", `${asg.id}-${st.studentId}`)
      const score = isGraded ? Math.min(asg.maxMarks, Math.round(asg.maxMarks * (0.72 + ((sIdx + aIdx) % 6) * 0.045))) : null
      subs.push({
        id: subId,
        studentId: st.studentId,
        textContent: isGraded
          ? "Completed all numerical derivations step-by-step and attached neat diagrams for each question."
          : "Uploaded neatly solved problem set and working notes before the submission deadline.",
        score,
        feedback: isGraded ? "Clean step-by-step derivation and correct SI unit conversions." : null,
        status: isGraded ? "GRADED" : "SUBMITTED",
      })
    }
    await client.query(
      `INSERT INTO assignment_submissions (id, "institutionId", "assignmentId", "studentId", "textContent", "submittedAt", score, feedback, status)
       SELECT r.id, $1, $2, r."studentId", r."textContent", now() - interval '2 days', r.score, r.feedback, r.status
         FROM jsonb_to_recordset($3::jsonb) AS r(id text, "studentId" text, "textContent" text, score double precision, feedback text, status text)
       ON CONFLICT ("assignmentId", "studentId") DO UPDATE
         SET "textContent" = EXCLUDED."textContent", score = EXCLUDED.score, feedback = EXCLUDED.feedback, status = EXCLUDED.status`,
      [institutionId, asg.id, JSON.stringify(subs)],
    )
    await trackInsertBatch(client, institutionId, "assignment_submissions", subs.map((s) => s.id))
  }

  // 5. LMS Study Materials (6 resources across Units 1-3 for realistic Syllabus % progress)
  const lmsDefs = [
    { id: IDS.materials[0], subjectId: IDS.subjects.phy1, unit: 1, title: "Units, Dimensions & Error Analysis — Lecture Handout", desc: "Detailed dimensional formulas, significant figure rules, and solved NCERT/KCET examples.", type: "PDF", url: "https://ncert.nic.in/textbook/pdf/keph101.pdf", size: 840000, classId: sections["1st PUC"].courseId, className: "1st PUC PCMB" },
    { id: IDS.materials[1], subjectId: IDS.subjects.phy1, unit: 2, title: "Laws of Motion & Friction — Problem Solving Guide", desc: "Free-body diagrams, equilibrium of concurrent forces, and banking of curved roads.", type: "PDF", url: "https://ncert.nic.in/textbook/pdf/keph104.pdf", size: 1120000, classId: sections["1st PUC"].courseId, className: "1st PUC PCMB" },
    { id: IDS.materials[2], subjectId: IDS.subjects.chm1, unit: 1, title: "Atomic Structure & Quantum Numbers — Visual Notes", desc: "Bohr model derivations, de Broglie relation, and electronic configuration charts.", type: "PDF", url: "https://ncert.nic.in/textbook/pdf/kech102.pdf", size: 960000, classId: sections["1st PUC"].courseId, className: "1st PUC PCMB" },
    { id: IDS.materials[3], subjectId: IDS.subjects.chm1, unit: 2, title: "Chemical Bonding & Molecular Orbital Theory", desc: "Hybridization summary tables and VSEPR shapes reference sheet for 1st PUC.", type: "PDF", url: "https://ncert.nic.in/textbook/pdf/kech104.pdf", size: 780000, classId: sections["1st PUC"].courseId, className: "1st PUC PCMB" },
    { id: IDS.materials[4], subjectId: IDS.subjects.phy2, unit: 1, title: "Electric Charges, Fields & Gauss's Law Derivations", desc: "Complete board-pattern derivations for dipole field, flux, and infinite charged sheets.", type: "PDF", url: "https://ncert.nic.in/textbook/pdf/leph101.pdf", size: 1250000, classId: sections["II PUC"].courseId, className: "II PUC PCMB" },
    { id: IDS.materials[5], subjectId: IDS.subjects.phy2, unit: 2, title: "Current Electricity & Kirchhoff's Rules Lab Manual", desc: "Wheatstone bridge and potentiometer practical circuit setup and viva questions.", type: "LINK", url: "https://phet.colorado.edu/en/simulations/circuit-construction-kit-dc", size: 320000, classId: sections["II PUC"].courseId, className: "II PUC PCMB" },
  ]
  for (const m of lmsDefs) {
    await client.query(
      `INSERT INTO lms_course_materials (id, "institutionId", "subjectId", title, description, "fileUrl", "fileType", "fileSizeBytes", "unitNumber", "uploadedAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now() - interval '5 days')
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, "fileUrl" = EXCLUDED."fileUrl", "fileType" = EXCLUDED."fileType"`,
      [m.id, institutionId, m.subjectId, m.title, m.desc, m.url, m.type, m.size, m.unit],
    )
    await trackInsert(client, institutionId, "lms_course_materials", m.id)

    const metaId = detUuid("lms-meta", m.id)
    await client.query(
      `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status)
       VALUES ($1, $2, $3, 'LMS_MATERIAL_META', $4, $5, 'APPROVED')
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "requestedDataJson" = EXCLUDED."requestedDataJson"`,
      [metaId, institutionId, teacher.userId, m.title, JSON.stringify({
        materialId: m.id,
        classId: m.classId,
        className: m.className,
        section: "A",
        unit: `Unit ${m.unit}`,
        isPublished: true,
        teacherId: teacher.id,
      })],
    )
    await trackInsert(client, institutionId, "approval_requests", metaId)
  }

  // 6. Quizzes + Questions + Student Attempts
  const quizDefs = [
    {
      id: IDS.quizzes.phy1,
      subjectId: IDS.subjects.phy1,
      title: "Kinematics & Laws of Motion — Weekly Quiz",
      duration: 20,
      points: 20,
      questions: [
        ["What is the SI unit of linear momentum?", "kg·m/s", "N·m", "kg·m/s²", "Joule·s", "A", 4],
        ["According to Newton's First Law, inertia of a body depends directly on its:", "Velocity", "Mass", "Acceleration", "Surface area", "B", 4],
        ["A body moving in a circle with constant speed has acceleration directed:", "Tangentially forward", "Radially outward", "Radially toward the center", "Zero acceleration", "C", 4],
        ["The area under a velocity-time graph represents:", "Acceleration", "Instantaneous force", "Displacement", "Impulse", "C", 4],
        ["Limiting static friction between two surfaces is independent of:", "Normal reaction", "Nature of surfaces", "Apparent area of contact", "Coefficient of friction", "C", 4],
      ],
    },
    {
      id: IDS.quizzes.chm1,
      subjectId: IDS.subjects.chm1,
      title: "Atomic Structure & Periodicity — Concept Check",
      duration: 15,
      points: 20,
      questions: [
        ["The principal quantum number (n) determines the:", "Shape of orbital", "Orientation of orbital", "Main energy shell and size", "Spin of electron", "C", 5],
        ["Which element has the highest electronegativity on the Pauling scale?", "Oxygen", "Chlorine", "Nitrogen", "Fluorine", "D", 5],
        ["Maximum number of electrons that can be accommodated in a d-subshell is:", "2", "6", "10", "14", "C", 5],
        ["The geometry of a methane (CH4) molecule according to VSEPR theory is:", "Trigonal planar", "Tetrahedral", "Square planar", "Linear", "B", 5],
      ],
    },
  ]

  for (const qz of quizDefs) {
    await client.query(
      `INSERT INTO quizzes (id, "institutionId", "subjectId", title, "durationMinutes", "totalPoints", "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6, now() - interval '4 days')
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "durationMinutes" = EXCLUDED."durationMinutes", "totalPoints" = EXCLUDED."totalPoints"`,
      [qz.id, institutionId, qz.subjectId, qz.title, qz.duration, qz.points],
    )
    await trackInsert(client, institutionId, "quizzes", qz.id)

    for (const [qIdx, q] of qz.questions.entries()) {
      const qId = detUuid("quiz-q", `${qz.id}-${qIdx + 1}`)
      await client.query(
        `INSERT INTO quiz_questions (id, "quizId", "questionText", "optionA", "optionB", "optionC", "optionD", "correctOption", points)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO UPDATE SET "questionText" = EXCLUDED."questionText", "correctOption" = EXCLUDED."correctOption"`,
        [qId, qz.id, ...q],
      )
      await trackInsert(client, institutionId, "quiz_questions", qId)
    }

    const qCfgId = `quiz-cfg-${qz.id}`
    await client.query(
      `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status)
       VALUES ($1, $2, $3, 'QUIZ_CONFIG', $4, $5, 'PUBLISHED')
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "requestedDataJson" = EXCLUDED."requestedDataJson", status = 'PUBLISHED'`,
      [qCfgId, institutionId, teacher.userId, qz.title, JSON.stringify({
        quizId: qz.id,
        classId: sections["1st PUC"].courseId,
        className: "1st PUC PCMB",
        sectionId: "sec-10a",
        section: "A",
        scheduledAt: "2026-12-06T09:00",
        closesAt: "2026-12-19T18:00",
        status: "published",
        teacherId: teacher.id,
      })],
    )
    await trackInsert(client, institutionId, "approval_requests", qCfgId)

    const attempts = puc1Students.slice(0, 65).map((st, idx) => ({
      id: detUuid("quiz-att", `${qz.id}-${st.studentId}`),
      studentId: st.studentId,
      score: Math.min(qz.points, 11 + ((idx + qz.title.length) % 10)),
      answersJson: JSON.stringify({ q1: "A", q2: "B", q3: "C" }),
    }))
    await client.query(
      `INSERT INTO quiz_attempts (id, "institutionId", "quizId", "studentId", score, "answersJson", "submittedAt")
       SELECT r.id, $1, $2, r."studentId", r.score, r."answersJson", now() - interval '1 day'
         FROM jsonb_to_recordset($3::jsonb) AS r(id text, "studentId" text, score double precision, "answersJson" text)
       ON CONFLICT (id) DO UPDATE SET score = EXCLUDED.score, "answersJson" = EXCLUDED."answersJson"`,
      [institutionId, qz.id, JSON.stringify(attempts)],
    )
    await trackInsertBatch(client, institutionId, "quiz_attempts", attempts.map((a) => a.id))
  }

  // 7. Internal Assessments (1 APPROVED, 1 PENDING HoD approval, 1 RETURNED in Correction Queue!)
  const iaDefs = [
    {
      iaId: IDS.iaApprovals.phy1,
      name: "Internal Assessment 1 — Mechanics & Motion",
      subjectId: IDS.subjects.phy1,
      className: "1st PUC PCMB",
      sectionId: "sec-10a",
      component: "Theory / Written Test",
      status: "APPROVED",
      remarksPrefix: "Consistent performance in numericals",
      adminRemarks: "Verified and approved for publication by HoD.",
      students: puc1Students,
    },
    {
      iaId: IDS.iaApprovals.chm1,
      name: "Internal Assessment 1 — Atomic Structure & Bonding",
      subjectId: IDS.subjects.chm1,
      className: "1st PUC PCMB",
      sectionId: "sec-10a",
      component: "Written Unit Assessment",
      status: "PENDING",
      remarksPrefix: "Good grasp of Lewis structures and periodic trends",
      adminRemarks: null,
      students: puc1Students,
    },
    {
      iaId: IDS.iaApprovals.phy2,
      name: "Practical Lab Record & Viva Evaluation",
      subjectId: IDS.subjects.phy2,
      className: "II PUC PCMB",
      sectionId: "sec-11a",
      component: "Practical / Lab Journal",
      status: "RETURNED",
      remarksPrefix: "Lab manual circuits verified cleanly",
      adminRemarks: "Please re-verify practical record marks for students absent during the December 3 lab session.",
      students: puc2Students,
    },
  ]

  for (const [iaIdx, ia] of iaDefs.entries()) {
    const iaRows = ia.students.map((st, idx) => ({
      id: detUuid("ia-rec", `${ia.iaId}-${st.studentId}`),
      studentId: st.studentId,
      enrollmentId: st.enrollmentId,
      marksObtained: Math.min(20, 12 + ((idx * 3 + iaIdx) % 9)),
      remarks: `${ia.remarksPrefix}`,
    }))
    await client.query(
      `INSERT INTO assessment_records (id, "institutionId", "studentId", "enrollmentId", "subjectId", "assessmentName", "maxMarks", "marksObtained", weightage, remarks, "conductedDate")
       SELECT r.id, $1, r."studentId", r."enrollmentId", $2, $3, 20, r."marksObtained", 10, r.remarks, '2026-12-03T10:00:00Z'::timestamp
         FROM jsonb_to_recordset($4::jsonb) AS r(id text, "studentId" text, "enrollmentId" text, "marksObtained" double precision, remarks text)
       ON CONFLICT (id) DO UPDATE SET "marksObtained" = EXCLUDED."marksObtained", remarks = EXCLUDED.remarks`,
      [institutionId, ia.subjectId, ia.name, JSON.stringify(iaRows)],
    )
    await trackInsertBatch(client, institutionId, "assessment_records", iaRows.map((r) => r.id))

    const aprId = `apr-ia-${ia.iaId}`
    await client.query(
      `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status, "adminRemarks", "reviewedByUserId", "reviewedAt")
       VALUES ($1, $2, $3, 'INTERNAL_ASSESSMENT', $4, $5, $6, $7, $8, CASE WHEN $6 = 'PENDING' THEN NULL ELSE now() END)
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "requestedDataJson" = EXCLUDED."requestedDataJson", status = EXCLUDED.status, "adminRemarks" = EXCLUDED."adminRemarks"`,
      [
        aprId,
        institutionId,
        teacher.userId,
        `IA Approval: ${ia.className} ${ia.name}`,
        JSON.stringify({
          title: ia.name,
          subjectId: ia.subjectId,
          className: ia.className,
          sectionId: ia.sectionId,
          mode: ia.component.includes("Practical") ? "LAB" : "OFFLINE",
          componentName: ia.component,
          publishedToStudents: ia.status === "APPROVED",
          correctionNote: ia.status === "RETURNED" ? ia.adminRemarks : undefined,
        }),
        ia.status,
        ia.adminRemarks,
        ia.status === "PENDING" ? null : teacher.userId,
      ],
    )
    await trackInsert(client, institutionId, "approval_requests", aprId)
  }

  // 8. Exam Schedules + Multi-subject Exam Results + Section Results + HoD Approvals + Student/Parent Report Cards
  // Exam 1: Mid-Term Examination — November 2026 (PUBLISHED -> Student & Parent Report Cards + Official PDF ready!)
  // Exam 2: December Periodic Assessment 2026 (SUBMITTED -> Waiting in HoD Section Result Approvals + Results Tracker, hidden from students!)
  const examDefs = [
    {
      id: IDS.exams.midterm,
      title: "Mid-Term Examination — November 2026",
      examType: "MIDTERM",
      startDate: "2026-11-12T09:00:00Z",
      endDate: "2026-11-18T16:00:00Z",
      isPublished: true,
      sectionStatus: "PUBLISHED",
      modStatus: "APPROVED",
      pubStatus: "APPROVED",
      subjects: [IDS.subjects.phy1, IDS.subjects.chm1, IDS.subjects.mat1],
    },
    {
      id: IDS.exams.unit2,
      title: "December Periodic Assessment 2026",
      examType: "INTERNAL",
      startDate: "2026-12-02T09:00:00Z",
      endDate: "2026-12-05T16:00:00Z",
      isPublished: false,
      sectionStatus: "SUBMITTED",
      modStatus: "SUBMITTED",
      pubStatus: "DRAFT",
      subjects: [IDS.subjects.phy1, IDS.subjects.chm1],
    },
  ]

  const subjectMetaById = Object.fromEntries(subjectDefs.map((s) => [s.id, s]))

  for (const [eIdx, ex] of examDefs.entries()) {
    await client.query(
      `INSERT INTO exam_schedules (id, "institutionId", "academicYearId", semester, title, "examType", "startDate", "endDate", "isPublished")
       VALUES ($1, $2, $3, 1, $4, $5, $6::timestamp, $7::timestamp, $8)
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "isPublished" = EXCLUDED."isPublished"`,
      [ex.id, institutionId, academicYear.id, ex.title, ex.examType, ex.startDate, ex.endDate, ex.isPublished],
    )
    await trackInsert(client, institutionId, "exam_schedules", ex.id)

    const marksByStudentId = new Map()
    for (const [subIdx, subId] of ex.subjects.entries()) {
      const subDef = subjectMetaById[subId]
      const resultRows = puc1Students.map((st, sIdx) => {
        const baseTheory = st.userId ? 54 : 38 + ((sIdx * 5 + subIdx * 7 + eIdx * 3) % 30)
        const internal = st.userId ? 25 : 17 + ((sIdx + subIdx) % 12)
        const total = baseTheory + internal
        const g = resolveGrade(total, 100)
        const markObj = {
          subjectId: subId,
          subjectCode: subDef?.code || "SUB",
          subjectName: subDef?.name || "Subject",
          credits: subDef?.credits || 4,
          theoryMarks: baseTheory,
          practicalMarks: internal,
          maxTheoryMarks: 70,
          maxPracticalMarks: 30,
          totalMarks: total,
          maxMarks: 100,
          percentage: Math.round((total / 100) * 1000) / 10,
          grade: g.grade,
          gradePoint: g.gp,
          isAbsent: false,
          isPassed: g.passed,
          remarks: g.passed ? "Pass" : "Needs Review",
        }
        if (!marksByStudentId.has(st.studentId)) marksByStudentId.set(st.studentId, [])
        marksByStudentId.get(st.studentId).push(markObj)

        return {
          id: detUuid("exam-res", `${ex.id}-${subId}-${st.studentId}`),
          studentId: st.studentId,
          internal,
          external: baseTheory,
          total,
          grade: g.grade,
          gp: g.gp,
          passed: g.passed,
        }
      })

      await client.query(
        `INSERT INTO exam_results (id, "institutionId", "examScheduleId", "studentId", "subjectId", "internalMarks", "externalMarks", "totalMarks", "maxMarks", grade, "gradePoint", credits, "isPassed", "publishedAt")
         SELECT r.id, $1, $2, r."studentId", $3, r.internal, r.external, r.total, 100, r.grade, r.gp, 4, r.passed, CASE WHEN $4 THEN '2026-11-25T10:00:00Z'::timestamp ELSE '2026-12-09T10:00:00Z'::timestamp END
           FROM jsonb_to_recordset($5::jsonb) AS r(id text, "studentId" text, internal double precision, external double precision, total double precision, grade text, gp double precision, passed boolean)
         ON CONFLICT (id) DO UPDATE
           SET "internalMarks" = EXCLUDED."internalMarks", "externalMarks" = EXCLUDED."externalMarks",
               "totalMarks" = EXCLUDED."totalMarks", grade = EXCLUDED.grade, "gradePoint" = EXCLUDED."gradePoint",
               "isPassed" = EXCLUDED."isPassed", "publishedAt" = EXCLUDED."publishedAt"`,
        [institutionId, ex.id, subId, ex.isPublished, JSON.stringify(resultRows)],
      )
      await trackInsertBatch(client, institutionId, "exam_results", resultRows.map((r) => r.id))

      // Moderation & Publication records matching Bug #6 reconciliation rules
      const entryId = `re-${ex.id}-${subId}`
      const modAprId = deterministicApprovalUuid("apr-res", entryId)
      const modPayload = {
        resultEntryId: entryId,
        examScheduleId: ex.id,
        subjectId: subId,
        section: "A",
        sectionId: "sec-10a",
        maxTheoryMarks: 70,
        maxPracticalMarks: 30,
        rowRemarks: {},
        updatedBy: teacher.fullName,
      }
      await client.query(
        `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status, "reviewedByUserId", "createdAt", "reviewedAt")
         VALUES ($1, $2, $3, 'RESULT_MODERATION', $4, $5, $6, $7, now() - interval '3 days', CASE WHEN $6 = 'APPROVED' THEN now() - interval '2 days' ELSE NULL END)
         ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, "requestedDataJson" = EXCLUDED."requestedDataJson"`,
        [modAprId, institutionId, teacher.userId, `Moderation: ${ex.title}`, JSON.stringify(modPayload), ex.modStatus, ex.modStatus === "APPROVED" ? teacher.userId : null],
      )
      await trackInsert(client, institutionId, "approval_requests", modAprId)

      if (ex.pubStatus === "APPROVED") {
        const pubAprId = deterministicApprovalUuid("apr-pub", entryId)
        await client.query(
          `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status, "reviewedByUserId", "createdAt", "reviewedAt")
           VALUES ($1, $2, $3, 'RESULT_PUBLICATION', $4, $5, 'APPROVED', $3, now() - interval '2 days', now() - interval '2 days')
           ON CONFLICT (id) DO UPDATE SET status = 'APPROVED', "requestedDataJson" = EXCLUDED."requestedDataJson"`,
          [pubAprId, institutionId, teacher.userId, `Publication: ${ex.title}`, JSON.stringify({ resultEntryId: entryId, examScheduleId: ex.id, subjectId: subId, status: "published" })],
        )
        await trackInsert(client, institutionId, "approval_requests", pubAprId)
      }
    }

    // Section Result Compilation (approval_requests + SECTION_RESULT + publishedSnapshot + audit trail)
    const sectionKey = `${ex.id}::1::A`
    const secAprId = deterministicApprovalUuid("apr-sec-res", sectionKey)
    const standingTags = {}
    const studentRemarks = {}
    const compiledStudentsUnsorted = []

    for (const [sIdx, st] of puc1Students.entries()) {
      let tag = "Average"
      let remark = "Steady effort in classroom discussions and written evaluations."
      if (st.userId || sIdx % 7 === 0) {
        tag = "Top Performer"
        remark = "Consistent conceptual clarity across Physics, Chemistry, and Mathematics."
      } else if (defaulterSet.has(st.studentId)) {
        tag = "Attendance Risk"
        remark = "Attendance dropped below 75%; regular class presence and parent review advised."
      } else if (sIdx % 11 === 0) {
        tag = "Needs Attention"
        remark = "Needs additional practice on numerical problem sets before the next internal test."
      }
      standingTags[st.studentId] = tag
      studentRemarks[st.studentId] = remark

      const subjectMarks = marksByStudentId.get(st.studentId) || []
      const obtainedTotal = subjectMarks.reduce((acc, m) => acc + (m.totalMarks || 0), 0)
      const maxTotal = subjectMarks.reduce((acc, m) => acc + (m.maxMarks || 100), 0)
      const overallPct = maxTotal > 0 ? Math.round((obtainedTotal / maxTotal) * 1000) / 10 : 0
      const overallG = resolveGrade(obtainedTotal, maxTotal)
      const totalCredits = subjectMarks.reduce((acc, m) => acc + (m.credits || 4), 0)
      const weightedPts = subjectMarks.reduce((acc, m) => acc + (m.gradePoint || 0) * (m.credits || 4), 0)
      const sgpa = totalCredits > 0 ? Math.round((weightedPts / totalCredits) * 100) / 100 : 0
      const attPct = defaulterSet.has(st.studentId) ? 60 : borderlineSet.has(st.studentId) ? 80 : 90
      compiledStudentsUnsorted.push({
        studentId: st.studentId,
        rollNo: st.rollNumber,
        admissionNo: st.admissionNumber,
        fullName: st.fullName || `${st.firstName || ""} ${st.lastName || ""}`.trim(),
        attendancePercent: attPct,
        attendancePresentDays: Math.round((attPct / 100) * 10),
        attendanceTotalDays: 10,
        subjectMarks,
        obtainedTotal,
        maxTotal,
        overallPercentage: overallPct,
        overallGrade: overallG.grade,
        sgpa,
        resultStatus: subjectMarks.every((m) => m.isPassed) ? "PASS" : "FAIL",
        rank: null,
        standingTag: tag,
        classTeacherRemark: remark,
      })
    }

    const sortedByPct = [...compiledStudentsUnsorted].sort((a, b) => b.overallPercentage - a.overallPercentage || b.obtainedTotal - a.obtainedTotal)
    const rankMap = new Map()
    let curRank = 0
    let prevPct = -1
    for (let i = 0; i < sortedByPct.length; i++) {
      if (sortedByPct[i].overallPercentage !== prevPct) {
        curRank = i + 1
        prevPct = sortedByPct[i].overallPercentage
      }
      rankMap.set(sortedByPct[i].studentId, curRank)
    }
    const snapshotStudents = compiledStudentsUnsorted.map((r) => ({ ...r, rank: rankMap.get(r.studentId) ?? null }))

    const publishedSnapshot = ex.sectionStatus === "PUBLISHED"
      ? {
          examScheduleId: ex.id,
          examName: ex.title,
          examType: ex.examType,
          academicYearName: academicYear.name,
          className: "1st PUC PCMB",
          section: "A",
          semester: 1,
          classTeacherName: teacher.fullName,
          hodName: teacher.fullName,
          hodRemarks: "Approved and published for 1st PUC Section A.",
          publishedAt: "2026-11-25T10:00:00.000Z",
          students: snapshotStudents,
        }
      : undefined

    const secPayload = {
      key: sectionKey,
      examScheduleId: ex.id,
      examName: ex.title,
      semester: 1,
      section: "A",
      classId: "cls-10",
      className: "Class 10",
      overallNote: ex.sectionStatus === "PUBLISHED"
        ? "1st PUC Section A achieved strong Mid-Term fundamentals across Physics, Chemistry, and Mathematics. Remedial tutorials scheduled for borderline students."
        : "Consolidated Unit Assessment marks for Physics & Chemistry compiled and submitted for HoD review.",
      submittedByTeacherId: teacher.id,
      submittedBy: teacher.fullName,
      submittedByUserId: teacher.userId,
      submittedAt: "2026-11-24T11:30:00.000Z",
      reviewedByHodId: ex.sectionStatus === "PUBLISHED" ? teacher.id : undefined,
      reviewedBy: ex.sectionStatus === "PUBLISHED" ? teacher.fullName : undefined,
      reviewedAt: ex.sectionStatus === "PUBLISHED" ? "2026-11-25T09:15:00.000Z" : undefined,
      hodRemarks: ex.sectionStatus === "PUBLISHED" ? "Approved and published for 1st PUC Section A." : undefined,
      publishedByTeacherId: ex.sectionStatus === "PUBLISHED" ? teacher.id : undefined,
      publishedBy: ex.sectionStatus === "PUBLISHED" ? teacher.fullName : undefined,
      publishedAt: ex.sectionStatus === "PUBLISHED" ? "2026-11-25T10:00:00.000Z" : undefined,
      publishedSnapshot,
      standingTags,
      studentRemarks,
    }
    await client.query(
      `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status, "reviewedByUserId", "createdAt", "reviewedAt")
       VALUES ($1, $2, $3, 'SECTION_RESULT', $4, $5, $6, $7, now() - interval '3 days', CASE WHEN $6 = 'PUBLISHED' THEN '2026-11-25T10:00:00Z'::timestamp ELSE NULL END)
       ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, "requestedDataJson" = EXCLUDED."requestedDataJson", title = EXCLUDED.title`,
      [secAprId, institutionId, teacher.userId, `${ex.title} — Class 10 - A`, JSON.stringify(secPayload), ex.sectionStatus, ex.sectionStatus === "PUBLISHED" ? teacher.userId : null],
    )
    await trackInsert(client, institutionId, "approval_requests", secAprId)

    // Audit trail for Section Results
    const auditSteps = ex.sectionStatus === "PUBLISHED"
      ? [
          { suf: "1", action: "SECTION_RESULT_SUBMITTED", ts: "2026-11-24T11:30:00Z", vals: { status: "submitted", note: "Submitted full section result for HoD approval." } },
          { suf: "2", action: "SECTION_RESULT_APPROVED", ts: "2026-11-25T09:15:00Z", vals: { status: "approved", note: "Approved consolidated marks register." } },
          { suf: "3", action: "SECTION_RESULT_PUBLISHED", ts: "2026-11-25T10:00:00Z", vals: { status: "published", note: "Published report cards to students and parents." } },
        ]
      : [
          { suf: "1", action: "SECTION_RESULT_SUBMITTED", ts: "2026-12-09T14:20:00Z", vals: { status: "submitted", note: "Submitted Periodic Assessment compilation for HoD review." } },
        ]
    for (const step of auditSteps) {
      const audId = detUuid("sec-audit", `${secAprId}-${step.suf}`)
      await client.query(
        `INSERT INTO audit_logs (id, "institutionId", "actorUserId", action, "entityType", "entityId", "newValuesJson", "createdAt", "userId")
         VALUES ($1, $2, $3, $4, 'SECTION_RESULT', $5, $6, $7::timestamp, $3)
         ON CONFLICT (id) DO UPDATE SET "newValuesJson" = EXCLUDED."newValuesJson"`,
        [audId, institutionId, teacher.userId, step.action, secAprId, JSON.stringify({ actorName: teacher.fullName, actorRole: step.suf === "1" ? "class_teacher" : "hod", ...step.vals }), step.ts],
      )
      await trackInsert(client, institutionId, "audit_logs", audId)
    }
  }

  // Student standing tags (SECTION_STANDING -> matches Student Academics & Class Teacher Students)
  const standingBatch = puc1Students.slice(0, 40).map((st, sIdx) => {
    const standing = st.userId || sIdx % 7 === 0 ? "Top Performer" : defaulterSet.has(st.studentId) ? "Attendance Risk" : sIdx % 5 === 0 ? "Needs Attention" : "Average"
    const remark = standing === "Top Performer"
      ? "Maintains strong attendance and top scores in PCM subjects."
      : standing === "Attendance Risk"
      ? "Parent meeting advised to improve morning session attendance."
      : "Participates actively in classroom discussions; encourage regular numerical revision."
    return {
      id: `apr-standing-${st.studentId}`,
      title: `Standing: ${st.fullName}`,
      json: JSON.stringify({
        studentId: st.studentId,
        standing,
        remark,
        updatedBy: teacher.fullName,
        updatedAt: "2026-11-25T10:00:00Z",
      }),
    }
  })
  if (standingBatch.length > 0) {
    await client.query(
      `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status)
       SELECT r.id, $1, $2, 'SECTION_STANDING', r.title, r.json, 'ACTIVE'
         FROM jsonb_to_recordset($3::jsonb) AS r(id text, title text, json text)
       ON CONFLICT (id) DO UPDATE SET "requestedDataJson" = EXCLUDED."requestedDataJson", status = 'ACTIVE'`,
      [institutionId, teacher.userId, JSON.stringify(standingBatch)],
    )
    await trackInsertBatch(client, institutionId, "approval_requests", standingBatch.map((s) => s.id))
  }

  // 9. Mentoring Records (12 real 1st PUC students including user-linked & borderline/defaulter students)
  const mentorTargets = [
    ...puc1Students.filter((s) => Boolean(s.userId)),
    ...puc1Students.filter((s) => defaulterSet.has(s.studentId)).slice(0, 4),
    ...puc1Students.filter((s) => !s.userId && !defaulterSet.has(s.studentId)).slice(0, 5),
  ].slice(0, 12)

  for (const [mIdx, st] of mentorTargets.entries()) {
    const mId = detUuid("mentoring", st.studentId)
    const isRisk = defaulterSet.has(st.studentId)
    const topic = isRisk
      ? "Attendance recovery plan, morning schedule discipline, and catching up on missed Physics derivations."
      : "Mid-Term review, PCM study timetable balancing, and weekly numerical practice targets."
    const actionItems = isRisk
      ? "Ensure minimum 85% attendance over the next 3 weeks; submit pending Chemistry worksheet."
      : "Complete 15 JEE/KCET-level Mechanics questions weekly and revise formula flashcards."
    const note = isRisk
      ? "Advised student to arrive by 8:30 AM and attend afternoon remedial clinic on Fridays."
      : "Student demonstrates steady analytical progress and good lab notebook discipline."
    await client.query(
      `INSERT INTO mentoring_records (id, "institutionId", "studentId", "mentorTeacherId", "sessionDate", "topicsDiscussed", "studentActionItems", "followUpDate", "isPrivateNote", "mentorNotes")
       VALUES ($1, $2, $3, $4, now() - (($5::int % 6) + 1) * interval '1 day', $6, $7, '2026-12-19T10:00:00Z'::timestamp, false, $8)
       ON CONFLICT (id) DO UPDATE SET "topicsDiscussed" = EXCLUDED."topicsDiscussed", "studentActionItems" = EXCLUDED."studentActionItems", "mentorNotes" = EXCLUDED."mentorNotes"`,
      [mId, institutionId, st.studentId, teacher.id, mIdx, topic, actionItems, note],
    )
    await trackInsert(client, institutionId, "mentoring_records", mId)
  }

  // 10. Teacher Logbook (6 teaching logs) & Student Logbook Reviews (6 real student lab logs)
  const teacherLogs = [
    { date: "2026-12-09", period: 1, className: "Class 10", sec: "A", subId: IDS.subjects.phy1, subName: "Physics", unit: "Unit 2: Laws of Motion", topic: "Impulse-Momentum Theorem and Conservation of Linear Momentum numericals", method: "Interactive", hw: "Solve NCERT Exercises 5.12 to 5.18", progress: 65, status: "APPROVED" },
    { date: "2026-12-08", period: 3, className: "Class 10", sec: "A", subId: IDS.subjects.chm1, subName: "Chemistry", unit: "Unit 3: Chemical Bonding", topic: "VSEPR geometry predictions for SF4, XeF4, and NH3 molecules", method: "Lab Demonstration", hw: "Prepare 3D ball-and-stick sketches for 6 molecules", progress: 58, status: "APPROVED" },
    { date: "2026-12-05", period: 2, className: "Class 11", sec: "A", subId: IDS.subjects.phy2, subName: "Physics", unit: "Unit 4: Electromagnetic Induction", topic: "Faraday's Laws, Lenz's Law polarity demonstrations and eddy current applications", method: "Lecture", hw: "Derive expression for motional EMF in rotating rod", progress: 72, status: "APPROVED" },
    { date: "2026-12-04", period: 1, className: "Class 10", sec: "A", subId: IDS.subjects.phy1, subName: "Physics", unit: "Unit 2: Laws of Motion", topic: "Static and kinetic friction coefficients on rough inclined planes", method: "Lab Demonstration", hw: "Complete practical observation table", progress: 60, status: "APPROVED" },
    { date: "2026-12-03", period: 4, className: "Class 10", sec: "A", subId: IDS.subjects.chm1, subName: "Chemistry", unit: "Unit 3: Chemical Bonding", topic: "Orbital hybridization (sp, sp2, sp3) in organic hydrocarbons", method: "Interactive", hw: "Draw sigma & pi bond diagrams for ethene and ethyne", progress: 52, status: "PENDING" },
    { date: "2026-12-02", period: 2, className: "Class 11", sec: "A", subId: IDS.subjects.phy2, subName: "Physics", unit: "Unit 4: Electromagnetic Induction", topic: "Self-inductance of a long solenoid and energy stored in magnetic field", method: "Lecture", hw: "Attempt 5 numerical problems from Unit 4 worksheet", progress: 68, status: "PENDING" },
  ]
  for (const [lIdx, log] of teacherLogs.entries()) {
    const lbId = `lb-sumit-${lIdx + 1}`
    const aprId = detUuid("tlog", lbId)
    await client.query(
      `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status, "reviewedByUserId", "reviewedAt")
       VALUES ($1, $2, $3, 'TEACHER_LOGBOOK', $4, $5, $6, CASE WHEN $6 = 'APPROVED' THEN $3 ELSE NULL END, CASE WHEN $6 = 'APPROVED' THEN now() - interval '1 day' ELSE NULL END)
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "requestedDataJson" = EXCLUDED."requestedDataJson", status = EXCLUDED.status`,
      [aprId, institutionId, teacher.userId, `Teaching Log: ${log.subName} — ${log.topic}`, JSON.stringify({
        id: lbId,
        classId: log.sec === "A" && log.subName === "Physics" && log.className === "Class 11" ? sections["II PUC"].courseId : sections["1st PUC"].courseId,
        className: log.className,
        section: log.sec,
        subjectId: log.subId,
        subjectName: log.subName,
        date: log.date,
        period: log.period,
        unit: log.unit,
        topicCovered: log.topic,
        teachingMethod: log.method,
        homeworkAssigned: log.hw,
        remarks: "Covered syllabus milestone on schedule; student doubts resolved.",
        syllabusProgressPercent: log.progress,
        status: log.status === "APPROVED" ? "approved" : "submitted",
      }), log.status],
    )
    await trackInsert(client, institutionId, "approval_requests", aprId)
  }

  // Student log_book_entries (linked to real 1st PUC students for Teacher /logbook Tab 2 + Student /logbook)
  const stuLogs = [
    { stu: puc1Students[0], type: "LAB", title: "Vernier Calipers & Screw Gauge Error Practical", desc: "Measured diameter and thickness of steel sphere and glass slab across 5 trials; computed least count and percentage error.", hours: 2.5, status: "APPROVED", feedback: "Zero error correction accurately tabulated." },
    { stu: puc1Students[1], type: "PROJECT", title: "Projectile Motion Trajectory Plotter", desc: "Recorded range vs launch angle readings for 15°, 30°, 45°, 60° and verified complementary angles yield equal range.", hours: 3.0, status: "APPROVED", feedback: "Neat graph plotting and theoretical comparison." },
    { stu: puc1Students[2], type: "LAB", title: "Titration of Oxalic Acid against KMnO4", desc: "Performed redox titration at 60°C and noted concordant burette readings at 18.4 mL.", hours: 2.0, status: "PENDING", feedback: null },
    { stu: puc1Students[3], type: "ASSIGNMENT", title: "VSEPR 3D Molecular Geometry Models", desc: "Constructed wire-and-clay geometry models demonstrating bond angles for tetrahedral and trigonal bipyramidal ions.", hours: 2.0, status: "PENDING", feedback: null },
    { stu: puc1Students[4], type: "LAB", title: "Simple Pendulum Determination of g", desc: "Measured time period for lengths 60 cm to 120 cm; plotted L vs T² linear graph.", hours: 2.5, status: "PENDING", feedback: null },
    { stu: puc1Students[5], type: "SEMINAR", title: "Applications of Thermodynamics in Refrigeration", desc: "Prepared concise 8-slide summary covering Carnot efficiency and heat pump coefficient of performance.", hours: 3.5, status: "APPROVED", feedback: "Well-structured explanation of PV diagrams." },
  ].filter((x) => Boolean(x.stu))

  for (const [sIdx, sl] of stuLogs.entries()) {
    const slogId = detUuid("slog", sl.stu.studentId)
    await client.query(
      `INSERT INTO log_book_entries (id, "institutionId", "studentId", "activityType", title, description, "entryDate", "hoursSpent", status, "supervisorFeedback")
       VALUES ($1, $2, $3, $4, $5, $6, now() - (($7::int + 1) * interval '1 day'), $8, $9, $10)
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, status = EXCLUDED.status, "supervisorFeedback" = EXCLUDED."supervisorFeedback"`,
      [slogId, institutionId, sl.stu.studentId, sl.type, sl.title, sl.desc, sIdx, sl.hours, sl.status, sl.feedback],
    )
    await trackInsert(client, institutionId, "log_book_entries", slogId)
  }

  // 11. Campus Duties (4 realistic standing duties for Sumit Kumar)
  const dutyDefs = [
    { key: "assembly", title: "Morning Assembly & Block A Discipline Monitoring", category: "Assembly", schedule: "Mon, Wed, Fri · 08:15 AM – 08:45 AM", location: "Main Quadrangle & Block A", status: "PENDING" },
    { key: "physics-lab", title: "1st & II PUC Physics Lab Equipment Readiness", category: "Lab Supervision", schedule: "Tue, Thu · 03:15 PM – 04:15 PM", location: "Physics Laboratory (Floor 2)", status: "PENDING" },
    { key: "science-club", title: "Science Olympiad & Quiz Club Mentoring", category: "Club", schedule: "Fridays · 02:30 PM – 03:30 PM", location: "Seminar Hall 1", status: "PENDING" },
    { key: "midterm-invigilation", title: "Mid-Term Examination Chief Invigilation Duty", category: "Discipline", schedule: "2026-11-12 to 2026-11-18 · 09:00 AM – 12:30 PM", location: "Examination Hall 1 & 2", status: "COMPLETED" },
  ]
  for (const duty of dutyDefs) {
    const dId = detUuid("duty", duty.key)
    await client.query(
      `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status, "createdAt")
       VALUES ($1, $2, $3, 'CAMPUS_DUTY', $4, $5, $6, now() - interval '10 days')
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "requestedDataJson" = EXCLUDED."requestedDataJson", status = EXCLUDED.status`,
      [dId, institutionId, teacher.userId, duty.title, JSON.stringify({
        title: duty.title,
        category: duty.category,
        schedule: duty.schedule,
        location: duty.location,
        assignedBy: "Principal Office — Shri Chaithanya Academy",
      }), duty.status],
    )
    await trackInsert(client, institutionId, "approval_requests", dId)
  }

  // 12. Teacher Leave Requests (1 Approved + 1 Pending for Sumit Kumar -> fills BOTH /leave & /hod/leave-approvals)
  const teacherLeaves = [
    {
      key: "past-approved",
      leaveType: "Casual Leave",
      fromDate: "2026-11-20",
      toDate: "2026-11-20",
      daysCount: 1,
      reason: "Family obligation in hometown after Mid-Term Examination valuation.",
      subName: otherTeacher?.fullName || "Department Coordinator",
      subId: otherTeacher?.id || null,
      handover: "Shared worksheet answer keys with 1st PUC Section A monitor and lab assistant.",
      status: "APPROVED",
      remarks: "Approved; Mid-Term schedules unaffected.",
    },
    {
      key: "upcoming-pending",
      leaveType: "Duty Leave",
      fromDate: "2026-12-21",
      toDate: "2026-12-22",
      daysCount: 2,
      reason: "Attending Karnataka PU Board Physics Practical Syllabus Orientation Workshop in Bengaluru.",
      subName: otherTeacher?.fullName || "Department Coordinator",
      subId: otherTeacher?.id || null,
      handover: "Unit 3 revision worksheets prepared and uploaded to LMS for both 1st and II PUC sections.",
      status: "PENDING",
      remarks: null,
    },
  ]
  for (const tl of teacherLeaves) {
    const tlId = detUuid("tleave", tl.key)
    await client.query(
      `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status, "adminRemarks", "reviewedByUserId", "reviewedAt")
       VALUES ($1, $2, $3, 'LEAVE', $4, $5, $6, $7, CASE WHEN $6 = 'APPROVED' THEN $3 ELSE NULL END, CASE WHEN $6 = 'APPROVED' THEN '2026-11-19T12:00:00Z'::timestamp ELSE NULL END)
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "requestedDataJson" = EXCLUDED."requestedDataJson", status = EXCLUDED.status`,
      [tlId, institutionId, teacher.userId, `${tl.leaveType}: ${tl.fromDate} to ${tl.toDate}`, JSON.stringify({
        teacherId: teacher.id,
        teacherName: teacher.fullName,
        department: "Science",
        leaveType: tl.leaveType,
        fromDate: tl.fromDate,
        toDate: tl.toDate,
        daysCount: tl.daysCount,
        reason: tl.reason,
        substituteTeacherId: tl.subId,
        substituteTeacherName: tl.subName,
        handoverNotes: tl.handover,
        reviewedByName: tl.status === "APPROVED" ? "Principal Office" : undefined,
      }), tl.status, tl.remarks],
    )
    await trackInsert(client, institutionId, "approval_requests", tlId)
  }

  // 13. Student Leave Requests (2 Pending + 2 Reviewed -> fills Class Teacher Leaves, Teacher Leave Student Tab, & Pending Approvals KPI)
  const stuLeaveTargets = puc1Students.slice(0, 4)
  const stuLeaveDefs = [
    { stu: stuLeaveTargets[0], type: "Medical", from: "2026-12-11", to: "2026-12-12", days: 2, reason: "Seasonal viral fever and doctor advised two days of rest.", status: "PENDING", remarks: null },
    { stu: stuLeaveTargets[1], type: "Family Function", from: "2026-12-14", to: "2026-12-14", days: 1, reason: "Attending elder sister's graduation ceremony.", status: "PENDING", remarks: null },
    { stu: stuLeaveTargets[2], type: "Sports / On-Duty", from: "2026-11-28", to: "2026-11-29", days: 2, reason: "Representing college at Inter-District Athletics Meet.", status: "APPROVED", remarks: "On-Duty approved with Sports Coordinator letter." },
    { stu: stuLeaveTargets[3], type: "Medical", from: "2026-11-25", to: "2026-11-25", days: 1, reason: "Dental checkup appointment in morning session.", status: "APPROVED", remarks: "Approved; notes shared via LMS." },
  ].filter((x) => Boolean(x.stu))

  for (const [idx, sl] of stuLeaveDefs.entries()) {
    const slId = detUuid("sleave", `${sl.stu.studentId}-${idx}`)
    await client.query(
      `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status, "adminRemarks", "reviewedByUserId", "reviewedAt")
       VALUES ($1, $2, $3, 'STUDENT_LEAVE', $4, $5, $6, $7, CASE WHEN $6 = 'PENDING' THEN NULL ELSE $8 END, CASE WHEN $6 = 'PENDING' THEN NULL ELSE now() - interval '3 days' END)
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "requestedDataJson" = EXCLUDED."requestedDataJson", status = EXCLUDED.status`,
      [slId, institutionId, sl.stu.userId || teacher.userId, `${sl.type} Leave — ${sl.stu.fullName}`, JSON.stringify({
        studentId: sl.stu.studentId,
        rollNo: sl.stu.rollNumber,
        studentName: sl.stu.fullName,
        className: "1st PUC",
        section: "A",
        leaveType: sl.type,
        fromDate: sl.from,
        toDate: sl.to,
        daysCount: sl.days,
        reason: sl.reason,
        guardianName: "Parent / Guardian",
        guardianPhone: sl.stu.phone || "On file",
      }), sl.status, sl.remarks, teacher.userId],
    )
    await trackInsert(client, institutionId, "approval_requests", slId)
  }

  // 14. Announcements, Targeted Notifications (for Teacher + Real Students + Parent) & Faculty Admin Queries
  const announcements = [
    { key: "midterm-published", title: "Mid-Term Examination Report Cards Published (1st PUC Section A)", msg: "Consolidated report cards for the November 2026 Mid-Term Examination have been approved and released. Students and parents can view subject-wise marks and download the official PDF.", cat: "ANNOUNCEMENT", role: "ALL", offsetDays: 3 },
    { key: "physics-practical-dec", title: "1st PUC Physics & Chemistry Practical Schedule — December 2026", msg: "Lab practical assessments for Laws of Motion and Volumetric Titration will run in Batch A and Batch B starting Monday, 14 Dec 2026. Bring verified lab journals.", cat: "ANNOUNCEMENT", role: "ALL", offsetDays: 2 },
    { key: "parent-attendance-review", title: "Attendance Shortage Advisory & Parent Interaction — 1st PUC Section A", msg: "Parents of students below 75% cumulative attendance are requested to meet the Class Teacher (Sumit Kumar) between 3:30 PM and 4:30 PM on Saturday, 12 Dec 2026.", cat: "ANNOUNCEMENT", role: "ALL", offsetDays: 1 },
    { key: "science-seminar", title: "Inter-College PU Science Colloquium Registrations Open", msg: "Interested 1st and II PUC PCMB students may submit their model abstracts in Physics or Chemistry to the Science Department staffroom by 16 Dec.", cat: "ANNOUNCEMENT", role: "ALL", offsetDays: 0 },
  ]

  const recipientUserIds = Array.from(
    new Set([
      teacher.userId,
      ...puc1Students.map((s) => s.userId).filter(Boolean),
    ]),
  )
  // Include linked guardian users if present
  const guardianUsers = (await client.query(`SELECT DISTINCT "userId"::text AS "userId" FROM guardian_accounts WHERE "institutionId" = $1`, [institutionId])).rows
  for (const g of guardianUsers) {
    if (g.userId) recipientUserIds.push(g.userId)
  }
  const uniqueRecipients = Array.from(new Set(recipientUserIds))

  for (const [nIdx, ann] of announcements.entries()) {
    const nId = detUuid("notif", ann.key)
    await client.query(
      `INSERT INTO notifications (id, "institutionId", title, message, category, "audienceRole", "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6, now() - ($7::int * interval '1 day'))
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, message = EXCLUDED.message, category = EXCLUDED.category`,
      [nId, institutionId, ann.title, ann.msg, ann.cat, ann.role, ann.offsetDays],
    )
    await trackInsert(client, institutionId, "notifications", nId)

    const recRows = uniqueRecipients.map((uId) => ({
      id: detUuid("notif-rec", `${nId}-${uId}`),
      userId: uId,
      isRead: uId === teacher.userId ? nIdx > 2 : false,
    }))
    await client.query(
      `INSERT INTO notification_recipients (id, "notificationId", "userId", "isRead", "readAt")
       SELECT r.id, $1, r."userId", r."isRead", CASE WHEN r."isRead" THEN now() ELSE NULL END
         FROM jsonb_to_recordset($2::jsonb) AS r(id text, "userId" text, "isRead" boolean)
       ON CONFLICT (id) DO UPDATE SET "isRead" = EXCLUDED."isRead"`,
      [nId, JSON.stringify(recRows)],
    )
    await trackInsertBatch(client, institutionId, "notification_recipients", recRows.map((r) => r.id))
  }

  // Additional Academic Notification for Teacher Bell & Dashboard KPI
  const extraNotifId = detUuid("notif", "hod-ia-review-pending")
  await client.query(
    `INSERT INTO notifications (id, "institutionId", title, message, category, "audienceRole", "createdAt")
     VALUES ($1, $2, 'HoD Review Queue: Chemistry IA & December Periodic Results', '1st PUC Chemistry Internal Assessment 1 marks and December Periodic Assessment section compilation are awaiting HoD approval.', 'EXAM', 'TEACHER', now() - interval '2 hours')
     ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, message = EXCLUDED.message`,
    [extraNotifId, institutionId],
  )
  await trackInsert(client, institutionId, "notifications", extraNotifId)
  const extraRecId = detUuid("notif-rec", `${extraNotifId}-${teacher.userId}`)
  await client.query(
    `INSERT INTO notification_recipients (id, "notificationId", "userId", "isRead")
     VALUES ($1, $2, $3, false)
     ON CONFLICT (id) DO UPDATE SET "isRead" = false`,
    [extraRecId, extraNotifId, teacher.userId],
  )
  await trackInsert(client, institutionId, "notification_recipients", extraRecId)

  // Faculty Queries (/communication -> Admin Queries tab)
  const facultyQueries = [
    {
      key: "projector-room-101",
      category: "INFRASTRUCTURE",
      subject: "Smartboard & Projector Calibration in PUC Room 101",
      desc: "HDMI input port on the classroom projector flickers during Physics simulation playback. Requesting AV technician inspection between 1:00 PM and 2:00 PM.",
      priority: "NORMAL",
      status: "RESOLVED",
      remarks: "AV technician replaced HDMI coupler and tested display output; confirmed operational.",
    },
    {
      key: "lab-apparatus-indent",
      category: "ACADEMIC",
      subject: "Vernier Calipers & Meter Bridge Replacement Indent",
      desc: "Four vernier calipers and two meter bridge jockey keys in Physics Lab 2 require replacement ahead of December practical sessions.",
      priority: "HIGH",
      status: "IN_PROGRESS",
      remarks: "Purchase indent approved by Principal Office; equipment scheduled for delivery on Dec 12.",
    },
  ]
  for (const fq of facultyQueries) {
    const fqId = detUuid("fquery", fq.key)
    await client.query(
      `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status, "adminRemarks", "reviewedByUserId", "createdAt", "reviewedAt")
       VALUES ($1, $2, $3, 'FACULTY_QUERY', $4, $5, $6, $7, $3, now() - interval '4 days', now() - interval '1 day')
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "requestedDataJson" = EXCLUDED."requestedDataJson", status = EXCLUDED.status, "adminRemarks" = EXCLUDED."adminRemarks"`,
      [fqId, institutionId, teacher.userId, fq.subject, JSON.stringify({
        category: fq.category,
        description: fq.desc,
        role: "FACULTY",
        priority: fq.priority,
        history: [
          { action: "SUBMITTED", actor: teacher.fullName, status: "PENDING", remarks: "Query submitted to institution administration.", timestamp: "2026-12-06T09:30:00Z" },
          { action: fq.status, actor: "Academic Administration", status: fq.status, remarks: fq.remarks, timestamp: "2026-12-09T15:00:00Z" },
        ],
      }), fq.status, fq.remarks],
    )
    await trackInsert(client, institutionId, "approval_requests", fqId)
  }

  // 15. HoD Faculty Attendance for Today (real teacher Sumit Kumar only)
  const todayIso = new Date().toLocaleDateString("en-CA")
  const hodAttId = detUuid("hod-fatt", todayIso)
  await client.query(
    `INSERT INTO approval_requests (id, "institutionId", "userId", "requestType", title, "requestedDataJson", status, "reviewedByUserId", "createdAt", "reviewedAt")
     VALUES ($1, $2, $3, 'FACULTY_ATTENDANCE', $4, $5, 'APPROVED', $3, now(), now())
     ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, "requestedDataJson" = EXCLUDED."requestedDataJson", "createdAt" = now()`,
    [hodAttId, institutionId, teacher.userId, `Faculty Attendance: Science (${todayIso})`, JSON.stringify({
      date: todayIso,
      department: "Science",
      markedBy: teacher.fullName,
      entries: [
        { teacherId: teacher.id, status: "present", remarks: "On campus; conducting scheduled 1st PUC and II PUC classes." },
      ],
    })],
  )
  await trackInsert(client, institutionId, "approval_requests", hodAttId)

  const summary = {
    seedBatchId: SEED_BATCH_ID,
    institution: ctx.institution.name,
    institutionSlug: ctx.institution.slug,
    academicYear: academicYear.name,
    teacher: { name: teacher.fullName, employeeId: teacher.employeeId },
    legacyCleanup,
    counts: {
      puc1Students: puc1Students.length,
      puc2Students: puc2Students.length,
      subjects: subjectDefs.length,
      timetableSlots: slotDefs.length,
      attendanceDates: attDates.length,
      assignments: asgDefs.length,
      lmsMaterials: lmsDefs.length,
      quizzes: quizDefs.length,
      internalAssessments: iaDefs.length,
      examSchedules: examDefs.length,
      mentoringSessions: mentorTargets.length,
      teacherLogbookEntries: teacherLogs.length,
      studentLogbookEntries: stuLogs.length,
      campusDuties: dutyDefs.length,
      teacherLeaveRequests: teacherLeaves.length,
      studentLeaveRequests: stuLeaveDefs.length,
      announcements: announcements.length,
      facultyQueries: facultyQueries.length,
    },
  }

  await client.query(
    `INSERT INTO teacher_portal_seed_batches (seed_batch_id, institution_id, teacher_employee_id, academic_year, summary_json, applied_at)
     VALUES ($1, $2::uuid, $3, $4, $5::jsonb, now())
     ON CONFLICT (seed_batch_id) DO UPDATE SET summary_json = EXCLUDED.summary_json, applied_at = now()`,
    [SEED_BATCH_ID, institutionId, EMPLOYEE_ID, TARGET_YEAR, JSON.stringify(summary)],
  )

  return summary
}

async function removeSeed(client, ctx) {
  const institutionId = ctx.institution.id
  if (!(await tableExists(client, "teacher_portal_seed_records"))) {
    return { removed: false, message: "No teacher_portal_seed_records table found." }
  }

  const recs = (await client.query(
    `SELECT table_name, record_id, action, previous_values
       FROM teacher_portal_seed_records
      WHERE seed_batch_id = $1 AND institution_id = $2::uuid`,
    [SEED_BATCH_ID, institutionId],
  )).rows

  const byTable = new Map()
  for (const r of recs) {
    if (!byTable.has(r.table_name)) byTable.set(r.table_name, [])
    byTable.get(r.table_name).push(r)
  }

  const deleteByIds = async (tbl) => {
    const ids = (byTable.get(tbl) || []).filter((x) => x.action === "INSERT").map((x) => x.record_id)
    if (ids.length === 0) return 0
    const res = await client.query(`DELETE FROM "${tbl}" WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, ids])
    return res.rowCount
  }

  // Child / dependent tables first
  const qAttIds = (byTable.get("quiz_attempts") || []).map((x) => x.record_id)
  if (qAttIds.length) await client.query(`DELETE FROM quiz_attempts WHERE "institutionId" = $1 AND id = ANY($2::text[])`, [institutionId, qAttIds])
  const qqIds = (byTable.get("quiz_questions") || []).map((x) => x.record_id)
  if (qqIds.length) await client.query(`DELETE FROM quiz_questions WHERE id = ANY($1::text[])`, [qqIds])
  await deleteByIds("quizzes")

  await deleteByIds("assignment_submissions")
  await deleteByIds("assignments")

  const nRecIds = (byTable.get("notification_recipients") || []).map((x) => x.record_id)
  if (nRecIds.length) await client.query(`DELETE FROM notification_recipients WHERE id = ANY($1::text[])`, [nRecIds])
  await deleteByIds("notifications")

  await deleteByIds("exam_results")
  await deleteByIds("exam_schedules")
  await deleteByIds("assessment_records")
  await deleteByIds("attendance_records")
  await deleteByIds("lms_course_materials")
  await deleteByIds("mentoring_records")
  await deleteByIds("log_book_entries")
  await deleteByIds("approval_requests")
  await deleteByIds("audit_logs")
  await deleteByIds("timetable_slots")
  await deleteByIds("subjects")

  // Restore snapshots BEFORE deleting enrollments/teacher links
  const stuSnapRestore = (byTable.get("Student") || []).map((snap) => ({
    id: snap.record_id,
    currentClassId: snap.previous_values?.currentClassId || null,
    currentSectionId: snap.previous_values?.currentSectionId || null,
    currentCourseId: snap.previous_values?.currentCourseId || null,
    currentAcademicYearId: snap.previous_values?.currentAcademicYearId || null,
    currentSemester: snap.previous_values?.currentSemester ?? 1,
  }))
  if (stuSnapRestore.length > 0) {
    await client.query(
      `UPDATE "Student" s
          SET "currentClassId" = r."currentClassId"::uuid,
              "currentSectionId" = r."currentSectionId"::uuid,
              "currentCourseId" = r."currentCourseId"::uuid,
              "currentAcademicYearId" = r."currentAcademicYearId"::uuid,
              "currentSemester" = r."currentSemester",
              "updatedAt" = now()
         FROM jsonb_to_recordset($1::jsonb) AS r(id text, "currentClassId" text, "currentSectionId" text, "currentCourseId" text, "currentAcademicYearId" text, "currentSemester" integer)
        WHERE s.id::text = r.id AND s."institutionId" = $2`,
      [JSON.stringify(stuSnapRestore), institutionId],
    )
  }
  await deleteByIds("enrollments")

  for (const snap of byTable.get("Section") || []) {
    await client.query(`UPDATE "Section" SET "classTeacherStaffId" = $1::uuid, "updatedAt" = now() WHERE id::text = $2 AND "institutionId" = $3::uuid`, [snap.previous_values?.classTeacherStaffId || null, snap.record_id, institutionId])
  }
  for (const snap of byTable.get("Department") || []) {
    await client.query(`UPDATE "Department" SET "hodStaffId" = $1::uuid, "updatedAt" = now() WHERE id::text = $2 AND "institutionId" = $3::uuid`, [snap.previous_values?.hodStaffId || null, snap.record_id, institutionId])
  }
  for (const snap of byTable.get("teachers") || []) {
    await client.query(`UPDATE teachers SET department = $1 WHERE id::text = $2 AND "institutionId" = $3`, [snap.previous_values?.department || null, snap.record_id, institutionId])
  }

  await client.query(`DELETE FROM teacher_portal_seed_records WHERE seed_batch_id = $1 AND institution_id = $2::uuid`, [SEED_BATCH_ID, institutionId])
  await client.query(`DELETE FROM teacher_portal_seed_batches WHERE seed_batch_id = $1 AND institution_id = $2::uuid`, [SEED_BATCH_ID, institutionId])
  return { removed: true, seedBatchId: SEED_BATCH_ID, processedRecords: recs.length }
}

async function main() {
  const mode = process.argv[2] || "--dry-run"
  if (!["--dry-run", "--apply", "--remove"].includes(mode)) {
    throw new Error("Usage: node scripts/seed-pra-gathi-teacher-portal.mjs [--dry-run|--apply|--remove]")
  }
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    const ctx = await loadContext(client)
    if (mode === "--dry-run") {
      await client.query("ROLLBACK")
      console.log(JSON.stringify({
        mode,
        seedBatchId: SEED_BATCH_ID,
        institution: ctx.institution,
        academicYear: ctx.academicYear.name,
        teacher: { employeeId: ctx.teacher.employeeId, fullName: ctx.teacher.fullName },
        coTeacher: ctx.otherTeacher ? { employeeId: ctx.otherTeacher.employeeId, fullName: ctx.otherTeacher.fullName } : null,
        realStudentCounts: {
          "1st PUC": ctx.studentsByClass["1st PUC"].length,
          "II PUC": ctx.studentsByClass["II PUC"].length,
        },
      }, null, 2))
      return
    }
    if (mode === "--remove") {
      const res = await removeSeed(client, ctx)
      await client.query("COMMIT")
      console.log(JSON.stringify(res, null, 2))
      return
    }
    const res = await applySeed(client, ctx)
    await client.query("COMMIT")
    console.log(JSON.stringify(res, null, 2))
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {})
    throw err
  } finally {
    client.release()
    await pool.end()
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})

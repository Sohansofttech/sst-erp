import "dotenv/config";
import crypto from "crypto";
import { PrismaClient, DayOfWeek, SubjectType } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const DEMO_TAG = "[DEMO]";
const TARGET_INSTITUTION_NAME = "Aarohan Institute of Technology (TEST)";
const TARGET_TEACHER_EMAIL = "sumit@junkitout.in";

/**
 * Generate a deterministic UUIDv4-formatted identifier from a seed key so
 * repeated runs target the exact same primary keys without duplicating rows.
 */
function demoUuid(key: string): string {
  const hash = crypto.createHash("sha256").update(`sst-demo-teacher:${key}`).digest("hex");
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `4${hash.slice(13, 16)}`,
    `8${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join("-");
}

function daysOffset(offsetDays: number, hour = 9, minute = 0): Date {
  const d = new Date();
  d.setUTCHours(hour, minute, 0, 0);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d;
}

function formatYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function assertSafeEnvironment(): URL {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "[SAFETY] Refusing to run demo seed when NODE_ENV is 'production'."
    );
  }

  const cloudEnvVars = [
    "VERCEL",
    "AWS_EXECUTION_ENV",
    "PRODUCTION_DATABASE_URL",
    "HEROKU",
    "FLY_APP_NAME",
    "RENDER",
    "KUBERNETES_SERVICE_HOST",
  ];
  for (const key of cloudEnvVars) {
    if (process.env[key]) {
      throw new Error(
        `[SAFETY] Refusing to run demo seed in cloud/production environment (${key} detected).`
      );
    }
  }

  if (process.env.DEMO_SEED_CONFIRM !== "true") {
    throw new Error(
      "[SAFETY] Confirmation required: set DEMO_SEED_CONFIRM=true to run demo seed."
    );
  }

  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) {
    throw new Error("[SAFETY] DATABASE_URL is not set.");
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("[SAFETY] DATABASE_URL is malformed.");
  }

  const host = parsed.hostname.toLowerCase();
  const isLocalHost = host === "localhost" || host === "127.0.0.1";
  const looksLikeCloudDb =
    !isLocalHost ||
    /supabase|neon\.tech|rds\.amazonaws|render\.com|railway|azure|cloudsql|prod/i.test(
      rawUrl
    );

  if (looksLikeCloudDb && process.env.ALLOW_CLOUD_TEST_DB !== "true") {
    throw new Error(
      `[SAFETY] DATABASE_URL (${host}) looks like a cloud/remote DB. Set ALLOW_CLOUD_TEST_DB=true only for explicitly designated TEST databases.`
    );
  }

  return parsed;
}

const INDIAN_FIRST_NAMES = [
  "Aarav",
  "Ananya",
  "Rohan",
  "Priya",
  "Siddharth",
  "Kavya",
  "Aditya",
  "Sneha",
  "Vikram",
  "Meera",
  "Karthik",
  "Divya",
  "Nikhil",
  "Shruti",
  "Pranav",
  "Ishita",
  "Arjun",
  "Nandini",
  "Varun",
  "Pooja",
  "Rahul",
  "Tanvi",
  "Harsh",
  "Swati",
  "Manish",
];

const INDIAN_LAST_NAMES = [
  "Kulkarni",
  "Iyer",
  "Deshmukh",
  "Nair",
  "Verma",
  "Reddy",
  "Joshi",
  "Menon",
  "Patil",
  "Krishnan",
  "Sharma",
  "Rao",
  "Bhat",
  "Hegde",
  "Chatterjee",
  "Agarwal",
  "Gowda",
  "Kamble",
  "Pillai",
  "Srinivasan",
  "Tiwari",
  "Kaur",
  "Mishra",
  "Shetty",
  "Banerjee",
];

const GUARDIAN_SURNAMES = [
  "Rajesh Kulkarni",
  "Suresh Iyer",
  "Prakash Deshmukh",
  "Ramesh Nair",
  "Vinod Verma",
  "Srinivas Reddy",
  "Mahesh Joshi",
  "Gopal Menon",
  "Santosh Patil",
  "Venkatesh Krishnan",
];

async function main() {
  const dbUrl = assertSafeEnvironment();
  const isLocal = ["localhost", "127.0.0.1"].includes(dbUrl.hostname.toLowerCase());

  const pool = new Pool({
    connectionString: dbUrl.toString(),
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 3,
  });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

  try {
    console.log("1. Looking up target institution & teacher...");
    const institution = await prisma.institution.findFirst({
      where: {
        name: { equals: TARGET_INSTITUTION_NAME, mode: "insensitive" },
      },
    });
    if (!institution) {
      throw new Error(`Target institution "${TARGET_INSTITUTION_NAME}" not found.`);
    }
    if (!institution.name.toUpperCase().includes("TEST")) {
      throw new Error(
        `[SAFETY] Refusing to seed non-TEST institution "${institution.name}".`
      );
    }

    const user = await prisma.user.findUnique({
      where: { email: TARGET_TEACHER_EMAIL },
      include: { teacherProfile: true },
    });
    if (!user || user.institutionId !== institution.id) {
      throw new Error(
        `Teacher user "${TARGET_TEACHER_EMAIL}" not found in "${institution.name}".`
      );
    }

    const teacher =
      user.teacherProfile ||
      (await prisma.teacher.findFirst({
        where: { userId: user.id, institutionId: institution.id },
      }));
    if (!teacher) {
      throw new Error(`Teacher profile record missing for "${TARGET_TEACHER_EMAIL}".`);
    }

    // Lookup colleague teacher (for HOD Leave & Substitution queue)
    const colleagueTeacher = await prisma.teacher.findFirst({
      where: {
        institutionId: institution.id,
        id: { not: teacher.id },
      },
      include: { user: { select: { id: true, fullName: true } } },
    });

    const academicYear = await prisma.academicYear.findFirst({
      where: { institutionId: institution.id, isCurrent: true },
      orderBy: { startDate: "desc" },
    });
    if (!academicYear) {
      throw new Error(`No current AcademicYear found for "${institution.name}".`);
    }

    const division = await prisma.institutionDivision.findFirst({
      where: { institutionId: institution.id, isDefault: true },
    });
    const course = await prisma.course.findFirst({
      where: { institutionId: institution.id },
      orderBy: { createdAt: "asc" },
    });
    if (!course) {
      throw new Error(`No Course found for "${institution.name}".`);
    }

    const instId = institution.id;
    console.log(
      `   Found Institution: ${institution.name} (${instId})\n` +
        `   Found Teacher: ${user.fullName} (user=${user.id}, teacher=${teacher.id})`
    );

    // -----------------------------------------------------------------------
    // 2. Subjects (3 realistic CSE/Maths subjects under existing Course)
    // -----------------------------------------------------------------------
    const subjectDefs = [
      {
        key: "sub-cs301",
        code: "DEMO-CS301",
        name: `${DEMO_TAG} Data Structures & Algorithms`,
        type: SubjectType.CORE_THEORY,
        credits: 4,
        hoursPerWeek: 4,
        semester: 1,
      },
      {
        key: "sub-cs302l",
        code: "DEMO-CS302L",
        name: `${DEMO_TAG} DBMS & SQL Lab`,
        type: SubjectType.PRACTICAL_LAB,
        credits: 2,
        hoursPerWeek: 3,
        semester: 1,
      },
      {
        key: "sub-ma301",
        code: "DEMO-MA301",
        name: `${DEMO_TAG} Discrete Mathematics & Graph Theory`,
        type: SubjectType.CORE_THEORY,
        credits: 4,
        hoursPerWeek: 4,
        semester: 2,
      },
    ];

    const subjects: Record<string, { id: string; code: string; name: string; semester: number }> = {};
    for (const s of subjectDefs) {
      const existingByCode = await prisma.subject.findFirst({
        where: { institutionId: instId, code: s.code },
      });
      const sub = existingByCode
        ? existingByCode
        : await prisma.subject.upsert({
            where: { id: demoUuid(s.key) },
            create: {
              id: demoUuid(s.key),
              institutionId: instId,
              courseId: course.id,
              code: s.code,
              name: s.name,
              type: s.type,
              credits: s.credits,
              hoursPerWeek: s.hoursPerWeek,
              semester: s.semester,
              status: "ACTIVE",
            },
            update: {},
          });
      subjects[s.key] = {
        id: sub.id,
        code: sub.code || s.code,
        name: sub.name,
        semester: sub.semester ?? s.semester,
      };
    }

    // -----------------------------------------------------------------------
    // 3. Students (3 sections x 25 = 75 realistic Indian engineering students)
    //    + Enrollments + GuardianAccounts/Links for first 10 mentees
    // -----------------------------------------------------------------------
    const sectionCohorts = [
      { key: "sem1-a", semester: 1, section: "A", rollPrefix: "AIT26CS1" },
      { key: "sem1-b", semester: 1, section: "B", rollPrefix: "AIT26CS2" },
      { key: "sem2-a", semester: 2, section: "A", rollPrefix: "AIT26MA3" },
    ];

    const seededStudents: Record<
      string,
      Array<{
        id: string;
        enrollmentId: string;
        rollNumber: string;
        firstName: string;
        lastName: string;
        semester: number;
        section: string;
      }>
    > = {
      "sem1-a": [],
      "sem1-b": [],
      "sem2-a": [],
    };

    const studentRows: any[] = [];
    const enrollmentRows: any[] = [];

    for (let cIdx = 0; cIdx < sectionCohorts.length; cIdx++) {
      const cohort = sectionCohorts[cIdx];
      for (let i = 0; i < 25; i++) {
        const idxStr = String(i + 1).padStart(2, "0");
        const firstName = INDIAN_FIRST_NAMES[(i + cIdx * 5) % INDIAN_FIRST_NAMES.length];
        const lastName = INDIAN_LAST_NAMES[(i * 3 + cIdx * 7) % INDIAN_LAST_NAMES.length];
        const rollNumber = `${cohort.rollPrefix}${idxStr}`;
        const admissionNumber = `ADM-DEMO-${cohort.key.toUpperCase()}-${idxStr}`;
        const studentUniqueId = `DEMO-STU-${cohort.key.toUpperCase()}-${idxStr}`;
        const studentId = demoUuid(`student-${cohort.key}-${idxStr}`);
        const enrollmentId = demoUuid(`enrollment-${cohort.key}-${idxStr}`);

        studentRows.push({
          id: studentId,
          institutionId: instId,
          studentUniqueId,
          rollNumber,
          admissionNumber,
          firstName,
          lastName,
          fullName: `${firstName} ${lastName}`,
          email: `${firstName.toLowerCase()}.${lastName.toLowerCase()}.${cohort.key}.${idxStr}@demo.aarohan.local`,
          phone: `98450${String(10000 + cIdx * 100 + i).slice(-5)}`,
          emergencyContact: `98451${String(20000 + cIdx * 100 + i).slice(-5)}`,
          dateOfBirth: new Date(2006, i % 12, 10 + (i % 15)),
          updatedAt: new Date(),
          currentDivisionId: division?.id ?? null,
          currentAcademicYearId: academicYear.id,
          currentCourseId: course.id,
          currentSemester: cohort.semester,
          currentSection: cohort.section,
          batch: "2026-2030",
          status: "ACTIVE",
        });

        enrollmentRows.push({
          id: enrollmentId,
          institutionId: instId,
          divisionId: division?.id ?? null,
          studentId,
          classId: null,
          academicYearId: academicYear.id,
          courseId: course.id,
          semester: cohort.semester,
          section: cohort.section,
          isPrimary: true,
          status: "ACTIVE",
        });

        seededStudents[cohort.key].push({
          id: studentId,
          enrollmentId,
          rollNumber,
          firstName,
          lastName,
          semester: cohort.semester,
          section: cohort.section,
        });
      }
    }

    await prisma.student.createMany({ data: studentRows, skipDuplicates: true });
    await prisma.enrollment.createMany({ data: enrollmentRows, skipDuplicates: true });

    // Guardian accounts & links for first 10 Sem 1 Sec A students (mentees)
    const guardianUserRows: any[] = [];
    const guardianAccRows: any[] = [];
    const guardianLinkRows: any[] = [];
    for (let i = 0; i < 10; i++) {
      const st = seededStudents["sem1-a"][i];
      const gUserId = demoUuid(`guardian-user-${i + 1}`);
      const gAccId = demoUuid(`guardian-acc-${i + 1}`);
      const gLinkId = demoUuid(`guardian-link-${i + 1}`);
      const gName = GUARDIAN_SURNAMES[i % GUARDIAN_SURNAMES.length];
      const gPhone = `98801${String(30100 + i)}`;

      guardianUserRows.push({
        id: gUserId,
        institutionId: instId,
        email: `demo.guardian.${i + 1}@demo.aarohan.local`,
        name: gName,
        fullName: gName,
        phone: gPhone,
        role: "PARENT",
        passwordHash: null,
        status: "ACTIVE",
        isActive: true,
        updatedAt: new Date(),
      });
      guardianAccRows.push({
        id: gAccId,
        institutionId: instId,
        userId: gUserId,
        fullName: gName,
        phone: gPhone,
        relationship: i % 2 === 0 ? "FATHER" : "MOTHER",
        occupation: i % 2 === 0 ? "Senior Engineer" : "Educator",
        address: "Bengaluru, Karnataka",
      });
      guardianLinkRows.push({
        id: gLinkId,
        institutionId: instId,
        guardianAccountId: gAccId,
        studentId: st.id,
        relationship: i % 2 === 0 ? "Father" : "Mother",
        isVerified: true,
        isPrimary: true,
        canAccessPortal: true,
      });
    }
    await prisma.user.createMany({ data: guardianUserRows, skipDuplicates: true });
    await prisma.guardianAccount.createMany({ data: guardianAccRows, skipDuplicates: true });
    await prisma.guardianLink.createMany({ data: guardianLinkRows, skipDuplicates: true });

    // -----------------------------------------------------------------------
    // 4. Weekly Timetable (Mon-Sat, 4 periods/day = 24 slots for Sumit Kumar)
    // -----------------------------------------------------------------------
    const daySchedule: Array<{
      day: DayOfWeek;
      periods: Array<{
        start: string;
        end: string;
        subjectKey: string;
        semester: number;
        section: string;
        room: string;
      }>;
    }> = [
      {
        day: DayOfWeek.MONDAY,
        periods: [
          { start: "10:00", end: "10:50", subjectKey: "sub-cs301", semester: 1, section: "A", room: "CSE-301" },
          { start: "11:10", end: "12:00", subjectKey: "sub-cs302l", semester: 1, section: "B", room: "CS Lab-2" },
          { start: "14:00", end: "14:50", subjectKey: "sub-ma301", semester: 2, section: "A", room: "LH-204" },
          { start: "15:00", end: "15:50", subjectKey: "sub-cs301", semester: 1, section: "B", room: "CSE-302" },
        ],
      },
      {
        day: DayOfWeek.TUESDAY,
        periods: [
          { start: "09:00", end: "09:50", subjectKey: "sub-ma301", semester: 2, section: "A", room: "LH-204" },
          { start: "10:00", end: "10:50", subjectKey: "sub-cs301", semester: 1, section: "A", room: "CSE-301" },
          { start: "11:10", end: "12:00", subjectKey: "sub-cs302l", semester: 1, section: "B", room: "CS Lab-2" },
          { start: "14:00", end: "14:50", subjectKey: "sub-cs301", semester: 1, section: "B", room: "CSE-302" },
        ],
      },
      {
        day: DayOfWeek.WEDNESDAY,
        periods: [
          { start: "09:00", end: "09:50", subjectKey: "sub-cs301", semester: 1, section: "A", room: "CSE-301" },
          { start: "10:00", end: "10:50", subjectKey: "sub-ma301", semester: 2, section: "A", room: "LH-204" },
          { start: "11:10", end: "12:00", subjectKey: "sub-cs302l", semester: 1, section: "B", room: "CS Lab-2" },
          { start: "14:00", end: "14:50", subjectKey: "sub-cs301", semester: 1, section: "A", room: "CS Lab-1" },
        ],
      },
      {
        day: DayOfWeek.THURSDAY,
        periods: [
          { start: "09:00", end: "09:50", subjectKey: "sub-cs302l", semester: 1, section: "B", room: "CS Lab-2" },
          { start: "10:00", end: "10:50", subjectKey: "sub-cs301", semester: 1, section: "A", room: "CSE-301" },
          { start: "11:10", end: "12:00", subjectKey: "sub-ma301", semester: 2, section: "A", room: "LH-204" },
          { start: "14:00", end: "14:50", subjectKey: "sub-cs301", semester: 1, section: "B", room: "CSE-302" },
        ],
      },
      {
        day: DayOfWeek.FRIDAY,
        periods: [
          { start: "09:00", end: "09:50", subjectKey: "sub-cs301", semester: 1, section: "A", room: "CSE-301" },
          { start: "10:00", end: "10:50", subjectKey: "sub-cs302l", semester: 1, section: "B", room: "CS Lab-2" },
          { start: "11:10", end: "12:00", subjectKey: "sub-ma301", semester: 2, section: "A", room: "LH-204" },
          { start: "14:00", end: "14:50", subjectKey: "sub-cs301", semester: 1, section: "B", room: "CSE-302" },
        ],
      },
      {
        day: DayOfWeek.SATURDAY,
        periods: [
          { start: "09:00", end: "09:50", subjectKey: "sub-ma301", semester: 2, section: "A", room: "LH-204" },
          { start: "10:00", end: "10:50", subjectKey: "sub-cs301", semester: 1, section: "A", room: "CSE-301" },
          { start: "11:10", end: "12:00", subjectKey: "sub-cs302l", semester: 1, section: "B", room: "CS Lab-2" },
          { start: "12:00", end: "12:50", subjectKey: "sub-cs301", semester: 1, section: "B", room: "Seminar Hall" },
        ],
      },
    ];

    for (const d of daySchedule) {
      for (let idx = 0; idx < d.periods.length; idx++) {
        const p = d.periods[idx];
        await pool.query(
          `INSERT INTO "public"."timetable_slots" (
            "id", "institutionId", "academicYearId", "courseId",
            "semester", "section", "subjectId", "teacherId",
            "startTime", "endTime", "dayOfWeek", "roomNumber",
            "status", "remarks"
          ) VALUES (
            $1, $2, $3::uuid, $4,
            $5, $6, $7, $8,
            $9, $10, $11::"DayOfWeek", $12,
            $13, $14
          ) ON CONFLICT ("id") DO NOTHING`,
          [
            demoUuid(`tt-${d.day}-${idx + 1}`),
            instId,
            academicYear.id,
            course.id,
            p.semester,
            p.section,
            subjects[p.subjectKey].id,
            teacher.id,
            p.start,
            p.end,
            d.day,
            p.room,
            "ACTIVE",
            `${DEMO_TAG} Scheduled slot`,
          ]
        );
      }
    }

    // -----------------------------------------------------------------------
    // 5. Attendance Records (last 30 days across all 3 cohorts)
    //    Students index 0,1,2 in sem1-a get <75% attendance (at_risk);
    //    Students index 3,4 get ~78% (watch); others get 85-96%.
    // -----------------------------------------------------------------------
    const attendanceRows: any[] = [];
    const workingDays: Date[] = [];
    for (let offset = 28; offset >= 1; offset--) {
      const d = daysOffset(-offset, 9, 30);
      if (d.getUTCDay() !== 0) {
        workingDays.push(d);
      }
    }

    const attPlans = [
      { cohortKey: "sem1-a", subjectKey: "sub-cs301", days: workingDays.slice(0, 20) },
      { cohortKey: "sem1-b", subjectKey: "sub-cs302l", days: workingDays.slice(4, 20) },
      { cohortKey: "sem2-a", subjectKey: "sub-ma301", days: workingDays.slice(4, 20) },
    ];

    for (const plan of attPlans) {
      const list = seededStudents[plan.cohortKey];
      const subId = subjects[plan.subjectKey].id;
      for (let dIdx = 0; dIdx < plan.days.length; dIdx++) {
        const dt = plan.days[dIdx];
        const ymd = formatYmd(dt);
        for (let sIdx = 0; sIdx < list.length; sIdx++) {
          const st = list[sIdx];
          let status = "PRESENT";
          if (sIdx < 3) {
            // ~65% attendance (at_risk defaulter)
            status = (dIdx + sIdx) % 3 === 0 ? "ABSENT" : dIdx % 7 === 0 ? "ABSENT" : "PRESENT";
          } else if (sIdx < 5) {
            // ~78% attendance (watch)
            status = (dIdx + sIdx) % 5 === 0 ? "ABSENT" : "PRESENT";
          } else {
            // ~90-95% attendance
            if ((dIdx + sIdx) % 13 === 0) status = "ABSENT";
            else if ((dIdx + sIdx) % 17 === 0) status = "LATE";
            else if ((dIdx + sIdx) % 23 === 0) status = "EXCUSED";
          }

          attendanceRows.push({
            id: demoUuid(`att-${plan.cohortKey}-${plan.subjectKey}-${ymd}-${st.rollNumber}`),
            institutionId: instId,
            studentId: st.id,
            enrollmentId: st.enrollmentId,
            subjectId: subId,
            date: dt,
            status,
            remarks: status === "EXCUSED" ? `${DEMO_TAG} Approved technical workshop OD` : null,
            recordedAt: dt,
          });
        }
      }
    }
    await prisma.attendanceRecord.createMany({ data: attendanceRows, skipDuplicates: true });

    // -----------------------------------------------------------------------
    // 6. Internal Assessments (3 components: Approved, Pending Approval, Returned/Correction)
    // -----------------------------------------------------------------------
    const iaDefs = [
      {
        key: "ia-1",
        cohortKey: "sem1-a",
        subjectKey: "sub-cs301",
        name: `${DEMO_TAG} IA-1 Theory Test: Trees & Graphs`,
        maxMarks: 40,
        weightage: 20,
        conductedOffset: -18,
        approvalStatus: "APPROVED",
        adminRemarks: "Verified and approved by HoD.",
        leaveBlankTail: 0,
      },
      {
        key: "ia-2",
        cohortKey: "sem1-b",
        subjectKey: "sub-cs302l",
        name: `${DEMO_TAG} IA-2 Lab Record & SQL Viva`,
        maxMarks: 30,
        weightage: 15,
        conductedOffset: -7,
        approvalStatus: "PENDING",
        adminRemarks: null,
        leaveBlankTail: 3,
      },
      {
        key: "ia-3",
        cohortKey: "sem2-a",
        subjectKey: "sub-ma301",
        name: `${DEMO_TAG} IA-3 Assignment: Graph Coloring`,
        maxMarks: 20,
        weightage: 10,
        conductedOffset: -12,
        approvalStatus: "RETURNED",
        adminRemarks: "Please verify Roll No AIT26MA304 and AIT26MA311 absent/re-test entries.",
        leaveBlankTail: 0,
      },
    ];

    const assessmentRows: any[] = [];
    const iaApprovalRows: any[] = [];

    for (const ia of iaDefs) {
      const list = seededStudents[ia.cohortKey];
      const subId = subjects[ia.subjectKey].id;
      const conductedDate = daysOffset(ia.conductedOffset, 10, 0);
      const computedIaId = `ia-${subId}-${encodeURIComponent(ia.name).replace(/%/g, "_")}`;

      for (let i = 0; i < list.length; i++) {
        const st = list[i];
        const isPendingEntry = ia.leaveBlankTail > 0 && i >= list.length - ia.leaveBlankTail;
        const isAbsent = !isPendingEntry && (i === 3 || i === 10) && ia.key !== "ia-2";
        const score = isPendingEntry
          ? 0
          : isAbsent
            ? 0
            : Math.min(ia.maxMarks, Math.round(ia.maxMarks * (0.52 + ((i * 7) % 45) / 100)));

        assessmentRows.push({
          id: demoUuid(`assess-${ia.key}-${st.rollNumber}`),
          institutionId: instId,
          studentId: st.id,
          enrollmentId: st.enrollmentId,
          subjectId: subId,
          assessmentName: ia.name,
          maxMarks: ia.maxMarks,
          marksObtained: score,
          weightage: ia.weightage,
          remarks: isAbsent ? "ABSENT" : isPendingEntry ? null : "Evaluated",
          conductedDate,
        });
      }

      iaApprovalRows.push({
        id: demoUuid(`apr-${ia.key}`),
        institutionId: instId,
        userId: user.id,
        requestType: "INTERNAL_ASSESSMENT",
        title: `IA: ${ia.name}`,
        status: ia.approvalStatus,
        adminRemarks: ia.adminRemarks,
        reviewedByUserId: ia.approvalStatus === "PENDING" ? null : user.id,
        reviewedAt: ia.approvalStatus === "PENDING" ? null : daysOffset(ia.conductedOffset + 2, 15, 0),
        requestedDataJson: JSON.stringify({
          assessmentId: computedIaId,
          title: ia.name,
          subjectId: subId,
          maxMarks: ia.maxMarks,
          weightagePercent: ia.weightage,
          studentCount: list.length,
        }),
      });
    }

    await prisma.assessmentRecord.createMany({ data: assessmentRows, skipDuplicates: true });
    await prisma.approvalRequest.createMany({ data: iaApprovalRows, skipDuplicates: true });

    // -----------------------------------------------------------------------
    // 7. Assignments & Submissions (5 assignments: active, past due, graded)
    // -----------------------------------------------------------------------
    const assignmentDefs = [
      {
        key: "asg-1",
        subjectKey: "sub-cs301",
        cohortKey: "sem1-a",
        title: `${DEMO_TAG} AVL Tree Rotations & Height Balancing`,
        description: "Implement LL, RR, LR, RL rotations in C++ or Java with complexity trace.",
        dueOffset: 5,
        totalPoints: 50,
        submittedCount: 10,
        gradedCount: 3,
      },
      {
        key: "asg-2",
        subjectKey: "sub-cs302l",
        cohortKey: "sem1-b",
        title: `${DEMO_TAG} SQL Joins & BCNF Normalization Case Study`,
        description: "Design an ER diagram and normalize to BCNF with 10 complex SQL queries.",
        dueOffset: 9,
        totalPoints: 30,
        submittedCount: 6,
        gradedCount: 0,
      },
      {
        key: "asg-3",
        subjectKey: "sub-cs301",
        cohortKey: "sem1-a",
        title: `${DEMO_TAG} Graph Traversal (BFS & DFS) Lab Sheet`,
        description: "Submit adjacency list implementation and cycle detection output screenshots.",
        dueOffset: -5,
        totalPoints: 40,
        submittedCount: 20,
        gradedCount: 14,
      },
      {
        key: "asg-4",
        subjectKey: "sub-cs302l",
        cohortKey: "sem1-b",
        title: `${DEMO_TAG} Relational Algebra & Indexing Practice`,
        description: "Solve relational algebra queries and B+ Tree order-4 insertion steps.",
        dueOffset: -12,
        totalPoints: 30,
        submittedCount: 22,
        gradedCount: 22,
      },
      {
        key: "asg-5",
        subjectKey: "sub-ma301",
        cohortKey: "sem2-a",
        title: `${DEMO_TAG} Recurrence Relations & Generating Functions`,
        description: "Solve 8 problems on homogeneous & non-homogeneous linear recurrences.",
        dueOffset: -3,
        totalPoints: 25,
        submittedCount: 18,
        gradedCount: 10,
      },
    ];

    const asgRows: any[] = [];
    const asgSubRows: any[] = [];

    for (const a of assignmentDefs) {
      const asgId = demoUuid(a.key);
      const list = seededStudents[a.cohortKey];
      asgRows.push({
        id: asgId,
        institutionId: instId,
        subjectId: subjects[a.subjectKey].id,
        title: a.title,
        description: a.description,
        dueDate: daysOffset(a.dueOffset, 23, 59),
        totalPoints: a.totalPoints,
        attachmentUrl: `https://cdn.example.edu/demo/${a.key}-spec.pdf`,
        createdAt: daysOffset(a.dueOffset - 10, 9, 0),
      });

      for (let i = 0; i < a.submittedCount && i < list.length; i++) {
        const st = list[i];
        const isGraded = i < a.gradedCount;
        const isLate = !isGraded && a.dueOffset < 0 && i % 5 === 0;
        asgSubRows.push({
          id: demoUuid(`asgsub-${a.key}-${st.rollNumber}`),
          institutionId: instId,
          assignmentId: asgId,
          studentId: st.id,
          fileUrl: `https://cdn.example.edu/demo/subs/${a.key}-${st.rollNumber}.pdf`,
          textContent: `Submitted solution notebook for ${a.title} by ${st.rollNumber}.`,
          submittedAt: daysOffset(a.dueOffset - (isLate ? -1 : 1), 16, 15),
          score: isGraded ? Math.round(a.totalPoints * (0.68 + ((i * 5) % 30) / 100)) : null,
          feedback: isGraded ? "Well structured solution and clean test cases." : null,
          status: isGraded ? "GRADED" : isLate ? "LATE" : "SUBMITTED",
        });
      }
    }

    await prisma.assignment.createMany({ data: asgRows, skipDuplicates: true });
    await prisma.assignmentSubmission.createMany({ data: asgSubRows, skipDuplicates: true });

    // -----------------------------------------------------------------------
    // 8. Study Materials (6 LMS materials across units)
    // -----------------------------------------------------------------------
    const materialDefs = [
      {
        key: "mat-1",
        subjectKey: "sub-cs301",
        title: `${DEMO_TAG} Unit 1 Lecture Notes: Asymptotic Analysis & Arrays`,
        description: "Big-O, Omega, Theta bounds, master theorem solved examples.",
        fileUrl: "https://cdn.example.edu/demo/cs301-unit1-notes.pdf",
        fileType: "PDF",
        fileSizeBytes: 1_450_000,
        unitNumber: 1,
        offset: -21,
      },
      {
        key: "mat-2",
        subjectKey: "sub-cs301",
        title: `${DEMO_TAG} Unit 2 Slides: Stacks, Queues & Linked Lists`,
        description: "Infix-to-postfix conversion, circular queues, doubly linked lists.",
        fileUrl: "https://cdn.example.edu/demo/cs301-unit2-slides.pptx",
        fileType: "PDF",
        fileSizeBytes: 2_320_000,
        unitNumber: 2,
        offset: -14,
      },
      {
        key: "mat-3",
        subjectKey: "sub-cs301",
        title: `${DEMO_TAG} Unit 3 Video Walkthrough: AVL & Red-Black Trees`,
        description: "Step-by-step rotation animations and balance factor invariants.",
        fileUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        fileType: "VIDEO_LINK",
        fileSizeBytes: null,
        unitNumber: 3,
        offset: -8,
      },
      {
        key: "mat-4",
        subjectKey: "sub-cs302l",
        title: `${DEMO_TAG} Unit 1 Lab Manual: PostgreSQL DDL & Constraints`,
        description: "Hands-on lab exercises for primary/foreign keys and check constraints.",
        fileUrl: "https://cdn.example.edu/demo/cs302l-lab-manual.pdf",
        fileType: "NOTES",
        fileSizeBytes: 980_000,
        unitNumber: 1,
        offset: -16,
      },
      {
        key: "mat-5",
        subjectKey: "sub-cs302l",
        title: `${DEMO_TAG} Unit 3 Reference: Query Optimization & EXPLAIN Plans`,
        description: "Interactive guide to B-Tree indexes and sequential vs index scans.",
        fileUrl: "https://www.postgresql.org/docs/current/using-explain.html",
        fileType: "LINK",
        fileSizeBytes: null,
        unitNumber: 3,
        offset: -4,
      },
      {
        key: "mat-6",
        subjectKey: "sub-ma301",
        title: `${DEMO_TAG} Unit 2 Notes: Posets, Lattices & Hasse Diagrams`,
        description: "Solved university question bank for partial orderings and equivalence.",
        fileUrl: "https://cdn.example.edu/demo/ma301-unit2-notes.pdf",
        fileType: "NOTES",
        fileSizeBytes: 1_120_000,
        unitNumber: 2,
        offset: -6,
      },
    ];

    await prisma.lmsCourseMaterial.createMany({
      data: materialDefs.map((m) => ({
        id: demoUuid(m.key),
        institutionId: instId,
        subjectId: subjects[m.subjectKey].id,
        title: m.title,
        description: m.description,
        fileUrl: m.fileUrl,
        fileType: m.fileType,
        fileSizeBytes: m.fileSizeBytes,
        unitNumber: m.unitNumber,
        uploadedAt: daysOffset(m.offset, 11, 0),
      })),
      skipDuplicates: true,
    });

    // -----------------------------------------------------------------------
    // 9. Quizzes (2 quizzes: 1 published with 15 results, 1 scheduled/upcoming)
    // -----------------------------------------------------------------------
    const quiz1Id = demoUuid("quiz-1");
    const quiz2Id = demoUuid("quiz-2");

    await prisma.quiz.createMany({
      data: [
        {
          id: quiz1Id,
          institutionId: instId,
          subjectId: subjects["sub-cs301"].id,
          title: `${DEMO_TAG} Unit 2 Quiz: Stacks, Queues & Binary Trees`,
          durationMinutes: 20,
          totalPoints: 20,
          createdAt: daysOffset(-6, 10, 0),
        },
        {
          id: quiz2Id,
          institutionId: instId,
          subjectId: subjects["sub-cs302l"].id,
          title: `${DEMO_TAG} Scheduled Quiz: Normalization & Transactions (Upcoming)`,
          durationMinutes: 25,
          totalPoints: 25,
          createdAt: daysOffset(0, 9, 0),
        },
      ],
      skipDuplicates: true,
    });

    const quizQuestions = [
      // Quiz 1 (4 x 5 = 20 pts)
      {
        id: demoUuid("q1-1"),
        quizId: quiz1Id,
        questionText: "What is the worst-case time complexity of searching in an AVL tree with n nodes?",
        optionA: "O(1)",
        optionB: "O(log n)",
        optionC: "O(n)",
        optionD: "O(n log n)",
        correctOption: "Option B",
        points: 5,
      },
      {
        id: demoUuid("q1-2"),
        quizId: quiz1Id,
        questionText: "Which data structure is used to evaluate a postfix expression?",
        optionA: "Queue",
        optionB: "Stack",
        optionC: "Binary Heap",
        optionD: "Hash Map",
        correctOption: "Option B",
        points: 5,
      },
      {
        id: demoUuid("q1-3"),
        quizId: quiz1Id,
        questionText: "In-order traversal of a Binary Search Tree produces elements in:",
        optionA: "Reverse sorted order",
        optionB: "Level order",
        optionC: "Sorted ascending order",
        optionD: "Random order",
        correctOption: "Option C",
        points: 5,
      },
      {
        id: demoUuid("q1-4"),
        quizId: quiz1Id,
        questionText: "Which traversal uses a FIFO queue?",
        optionA: "Breadth-First Search (BFS)",
        optionB: "Depth-First Search (DFS)",
        optionC: "Post-order Traversal",
        optionD: "Pre-order Traversal",
        correctOption: "Option A",
        points: 5,
      },
      // Quiz 2 (5 x 5 = 25 pts)
      {
        id: demoUuid("q2-1"),
        quizId: quiz2Id,
        questionText: "Which normal form eliminates transitive dependencies of non-prime attributes?",
        optionA: "1NF",
        optionB: "2NF",
        optionC: "3NF",
        optionD: "Unnormalized",
        correctOption: "Option C",
        points: 5,
      },
      {
        id: demoUuid("q2-2"),
        quizId: quiz2Id,
        questionText: "In ACID properties, what ensures committed changes survive system crashes?",
        optionA: "Atomicity",
        optionB: "Consistency",
        optionC: "Isolation",
        optionD: "Durability",
        correctOption: "Option D",
        points: 5,
      },
      {
        id: demoUuid("q2-3"),
        quizId: quiz2Id,
        questionText: "Which SQL clause filters grouped aggregate rows?",
        optionA: "WHERE",
        optionB: "HAVING",
        optionC: "ORDER BY",
        optionD: "DISTINCT",
        correctOption: "Option B",
        points: 5,
      },
      {
        id: demoUuid("q2-4"),
        quizId: quiz2Id,
        questionText: "A relation is in BCNF if for every non-trivial functional dependency X -> Y:",
        optionA: "X is a superkey",
        optionB: "Y is a superkey",
        optionC: "X is prime",
        optionD: "Y is non-prime",
        correctOption: "Option A",
        points: 5,
      },
      {
        id: demoUuid("q2-5"),
        quizId: quiz2Id,
        questionText: "Which index structure is PostgreSQL's default for equality and range queries?",
        optionA: "GIN",
        optionB: "B-Tree",
        optionC: "BRIN",
        optionD: "Hash",
        correctOption: "Option B",
        points: 5,
      },
    ];
    await prisma.quizQuestion.createMany({ data: quizQuestions, skipDuplicates: true });

    const quizAttemptRows: any[] = [];
    for (let i = 0; i < 15; i++) {
      const st = seededStudents["sem1-a"][i];
      const score = [20, 15, 20, 10, 15, 20, 15, 10, 20, 15, 15, 20, 10, 15, 20][i];
      quizAttemptRows.push({
        id: demoUuid(`qattempt-1-${st.rollNumber}`),
        institutionId: instId,
        quizId: quiz1Id,
        studentId: st.id,
        score,
        answersJson: JSON.stringify({
          answers: {
            [demoUuid("q1-1")]: "Option B",
            [demoUuid("q1-2")]: "Option B",
            [demoUuid("q1-3")]: score >= 15 ? "Option C" : "Option A",
            [demoUuid("q1-4")]: score === 20 ? "Option A" : "Option B",
          },
          feedback: score === 20 ? "Excellent conceptual clarity." : "Review tree traversal questions.",
        }),
        submittedAt: daysOffset(-5, 14, 15 + i),
      });
    }
    await prisma.quizAttempt.createMany({ data: quizAttemptRows, skipDuplicates: true });

    // -----------------------------------------------------------------------
    // 10. Teaching Log Book (last 2 weeks) + Student Project/Internship Log Reviews
    // -----------------------------------------------------------------------
    const logbookDefs = [
      { offset: -13, period: 2, subjectKey: "sub-cs301", sec: "A", unit: "Unit 2: Trees", topic: `${DEMO_TAG} Binary Search Tree insertion and deletion cases`, method: "Lecture", hw: "Implement BST delete with inorder successor", pct: 46, status: "APPROVED" },
      { offset: -11, period: 3, subjectKey: "sub-cs302l", sec: "B", unit: "Unit 2: SQL Queries", topic: `${DEMO_TAG} Multi-table INNER and LEFT OUTER JOIN lab`, method: "Lab Demo", hw: "Complete Lab Sheet 4 queries", pct: 50, status: "APPROVED" },
      { offset: -9, period: 1, subjectKey: "sub-ma301", sec: "A", unit: "Unit 2: Relations", topic: `${DEMO_TAG} Partial orders, Hasse diagrams and lattices`, method: "Interactive", hw: "Exercise 2.4 Q1-Q6", pct: 55, status: "APPROVED" },
      { offset: -7, period: 2, subjectKey: "sub-cs301", sec: "A", unit: "Unit 3: Balanced Trees", topic: `${DEMO_TAG} AVL Tree LL, RR, LR, RL rotations`, method: "Lecture", hw: "Trace insertions for sequence [10,20,30,15,25]", pct: 60, status: "APPROVED" },
      { offset: -5, period: 4, subjectKey: "sub-cs302l", sec: "B", unit: "Unit 3: Normalization", topic: `${DEMO_TAG} Functional dependencies & 3NF decomposition`, method: "Activity", hw: "Normalize Library schema to BCNF", pct: 64, status: "APPROVED" },
      { offset: -3, period: 1, subjectKey: "sub-cs301", sec: "A", unit: "Unit 3: Heaps", topic: `${DEMO_TAG} Min-Heap, Max-Heapify and Heap Sort analysis`, method: "Lecture", hw: "Solve Priority Queue worksheet", pct: 69, status: "APPROVED" },
      { offset: -2, period: 3, subjectKey: "sub-ma301", sec: "A", unit: "Unit 3: Graph Theory", topic: `${DEMO_TAG} Eulerian circuits, Hamiltonian paths & planarity`, method: "Lecture", hw: "Proof problems 3.1-3.4", pct: 72, status: "PENDING" },
      { offset: -1, period: 2, subjectKey: "sub-cs301", sec: "A", unit: "Unit 4: Graphs", topic: `${DEMO_TAG} BFS, DFS and Topological Sort with DAGs`, method: "Lab Demo", hw: "Lab assignment: Detect cycle in directed graph", pct: 74, status: "PENDING" },
    ];

    const logbookApprovalRows = logbookDefs.map((lb, idx) => {
      const sub = subjects[lb.subjectKey];
      const entryUuid = demoUuid(`lb-entry-${idx + 1}`);
      return {
        id: demoUuid(`apr-lb-${idx + 1}`),
        institutionId: instId,
        userId: user.id,
        requestType: "TEACHER_LOGBOOK",
        title: `Teaching Log: ${sub.name} — ${lb.topic}`,
        status: lb.status,
        reviewedByUserId: lb.status === "APPROVED" ? user.id : null,
        reviewedAt: lb.status === "APPROVED" ? daysOffset(lb.offset + 1, 16, 0) : null,
        requestedDataJson: JSON.stringify({
          id: entryUuid,
          date: formatYmd(daysOffset(lb.offset)),
          period: lb.period,
          classId: `cls-${sub.semester === 1 ? "10" : "11"}`,
          className: sub.semester === 1 ? "B.Tech CSE Sem 3" : "B.Tech CSE Sem 4",
          section: lb.sec,
          subjectId: sub.id,
          subjectName: sub.name,
          unit: lb.unit,
          topicCovered: lb.topic,
          teachingMethod: lb.method,
          homeworkAssigned: lb.hw,
          syllabusProgressPercent: lb.pct,
        }),
      };
    });
    await prisma.approvalRequest.createMany({ data: logbookApprovalRows, skipDuplicates: true });

    // Student Project / Internship Log Reviews (LogBookEntry)
    await prisma.logBookEntry.createMany({
      data: [
        {
          id: demoUuid("student-lb-1"),
          institutionId: instId,
          studentId: seededStudents["sem1-a"][0].id,
          activityType: "PROJECT",
          title: `${DEMO_TAG} Smart Campus Energy Telemetry Prototype`,
          description: "Designed MQTT ingestion pipeline and time-series PostgreSQL schema for lab power meters.",
          entryDate: daysOffset(-3, 15, 0),
          hoursSpent: 6.5,
          status: "SUBMITTED",
          supervisorFeedback: null,
        },
        {
          id: demoUuid("student-lb-2"),
          institutionId: instId,
          studentId: seededStudents["sem1-a"][2].id,
          activityType: "RESEARCH",
          title: `${DEMO_TAG} Graph Neural Networks Literature Survey`,
          description: "Benchmarked GCN vs GAT on citation datasets and documented F1 scores.",
          entryDate: daysOffset(-7, 16, 0),
          hoursSpent: 8.0,
          status: "APPROVED",
          supervisorFeedback: "Thorough comparative table; approved and locked for Term 1 evaluation.",
        },
        {
          id: demoUuid("student-lb-3"),
          institutionId: instId,
          studentId: seededStudents["sem1-a"][5].id,
          activityType: "PRACTICAL",
          title: `${DEMO_TAG} Mini-Project: Inventory Microservice API`,
          description: "Implemented REST endpoints for warehouse stock tracking.",
          entryDate: daysOffset(-5, 14, 0),
          hoursSpent: 4.5,
          status: "RETURNED",
          supervisorFeedback: "Include database indexing benchmarks and unit test coverage report.",
        },
      ],
      skipDuplicates: true,
    });

    // -----------------------------------------------------------------------
    // 11. Leave & Substitution (2 past + 1 pending teacher leave, 1 colleague substitution, 3 student leaves)
    // -----------------------------------------------------------------------
    const leaveApprovalRows: any[] = [
      {
        id: demoUuid("leave-past-approved"),
        institutionId: instId,
        userId: user.id,
        requestType: "LEAVE",
        title: `${DEMO_TAG} Casual Leave: ${formatYmd(daysOffset(-20))} to ${formatYmd(daysOffset(-19))} (2 days)`,
        status: "APPROVED",
        adminRemarks: "Approved by Principal. Handover verified with Prof. Soma Shekar.",
        reviewedAt: daysOffset(-21, 14, 0),
        createdAt: daysOffset(-22, 10, 0),
        requestedDataJson: JSON.stringify({
          leaveType: "Casual Leave",
          fromDate: formatYmd(daysOffset(-20)),
          toDate: formatYmd(daysOffset(-19)),
          daysCount: 2,
          reason: `${DEMO_TAG} Family wedding in Mysuru`,
          substituteTeacherName: colleagueTeacher?.user?.fullName || "Prof. Soma Shekar",
          handoverNotes: "Slides & AVL worksheet uploaded to LMS Unit 2.",
        }),
      },
      {
        id: demoUuid("leave-past-rejected"),
        institutionId: instId,
        userId: user.id,
        requestType: "LEAVE",
        title: `${DEMO_TAG} Academic Leave: ${formatYmd(daysOffset(-10))} to ${formatYmd(daysOffset(-10))} (1 day)`,
        status: "REJECTED",
        adminRemarks: "Declined due to scheduled IA-1 invigilation & lab assessment.",
        reviewedAt: daysOffset(-11, 16, 0),
        createdAt: daysOffset(-12, 11, 0),
        requestedDataJson: JSON.stringify({
          leaveType: "Academic Leave",
          fromDate: formatYmd(daysOffset(-10)),
          toDate: formatYmd(daysOffset(-10)),
          daysCount: 1,
          reason: `${DEMO_TAG} External FDP workshop at IIIT-B`,
          substituteTeacherName: colleagueTeacher?.user?.fullName || "Prof. Soma Shekar",
          handoverNotes: "Rescheduled lab batch.",
        }),
      },
      {
        id: demoUuid("leave-pending"),
        institutionId: instId,
        userId: user.id,
        requestType: "LEAVE",
        title: `${DEMO_TAG} Casual Leave: ${formatYmd(daysOffset(6))} to ${formatYmd(daysOffset(7))} (2 days)`,
        status: "PENDING",
        adminRemarks: null,
        reviewedAt: null,
        createdAt: daysOffset(-1, 9, 30),
        requestedDataJson: JSON.stringify({
          leaveType: "Casual Leave",
          fromDate: formatYmd(daysOffset(6)),
          toDate: formatYmd(daysOffset(7)),
          daysCount: 2,
          reason: `${DEMO_TAG} Attending IEEE Symposium & family commitment`,
          substituteTeacherName: colleagueTeacher?.user?.fullName || "Prof. Soma Shekar",
          handoverNotes: "Share Graph Traversal practice sheet stored in Staff Room Cabinet B.",
        }),
      },
      // Student Leave / On-Duty Requests (Sem 1 Sec A)
      {
        id: demoUuid("st-leave-1"),
        institutionId: instId,
        userId: user.id,
        requestType: "STUDENT_LEAVE",
        title: `${DEMO_TAG} Student Leave: ${seededStudents["sem1-a"][0].firstName}`,
        status: "PENDING",
        adminRemarks: null,
        createdAt: daysOffset(-1, 11, 0),
        requestedDataJson: JSON.stringify({
          studentId: seededStudents["sem1-a"][0].id,
          rollNo: seededStudents["sem1-a"][0].rollNumber,
          studentName: `${seededStudents["sem1-a"][0].firstName} ${seededStudents["sem1-a"][0].lastName}`,
          className: "B.Tech CSE Sem 3",
          section: "A",
          leaveType: "Medical",
          fromDate: formatYmd(daysOffset(1)),
          toDate: formatYmd(daysOffset(2)),
          daysCount: 2,
          reason: `${DEMO_TAG} Viral fever — medical certificate attached by parent.`,
          guardianName: GUARDIAN_SURNAMES[0],
          guardianPhone: "9880130100",
        }),
      },
      {
        id: demoUuid("st-leave-2"),
        institutionId: instId,
        userId: user.id,
        requestType: "STUDENT_LEAVE",
        title: `${DEMO_TAG} Student On-Duty: ${seededStudents["sem1-a"][4].firstName}`,
        status: "PENDING",
        adminRemarks: null,
        createdAt: daysOffset(0, 8, 45),
        requestedDataJson: JSON.stringify({
          studentId: seededStudents["sem1-a"][4].id,
          rollNo: seededStudents["sem1-a"][4].rollNumber,
          studentName: `${seededStudents["sem1-a"][4].firstName} ${seededStudents["sem1-a"][4].lastName}`,
          className: "B.Tech CSE Sem 3",
          section: "A",
          leaveType: "On-Duty",
          fromDate: formatYmd(daysOffset(3)),
          toDate: formatYmd(daysOffset(4)),
          daysCount: 2,
          reason: `${DEMO_TAG} Representing Aarohan Institute at Smart India Hackathon Regional Round.`,
          guardianName: GUARDIAN_SURNAMES[4],
          guardianPhone: "9880130104",
        }),
      },
      {
        id: demoUuid("st-leave-3"),
        institutionId: instId,
        userId: user.id,
        requestType: "STUDENT_LEAVE",
        title: `${DEMO_TAG} Student Leave Approved: ${seededStudents["sem1-a"][6].firstName}`,
        status: "APPROVED",
        adminRemarks: "Approved On-Duty for Inter-Collegiate Coding Contest.",
        reviewedAt: daysOffset(-4, 15, 0),
        createdAt: daysOffset(-5, 10, 0),
        requestedDataJson: JSON.stringify({
          studentId: seededStudents["sem1-a"][6].id,
          rollNo: seededStudents["sem1-a"][6].rollNumber,
          studentName: `${seededStudents["sem1-a"][6].firstName} ${seededStudents["sem1-a"][6].lastName}`,
          className: "B.Tech CSE Sem 3",
          section: "A",
          leaveType: "On-Duty",
          fromDate: formatYmd(daysOffset(-3)),
          toDate: formatYmd(daysOffset(-3)),
          daysCount: 1,
          reason: `${DEMO_TAG} ICPC Asia Regional Online Qualifier`,
          guardianName: GUARDIAN_SURNAMES[6],
          guardianPhone: "9880130106",
        }),
      },
    ];

    if (colleagueTeacher?.user?.id) {
      leaveApprovalRows.push({
        id: demoUuid("colleague-leave-sub"),
        institutionId: instId,
        userId: colleagueTeacher.user.id,
        requestType: "LEAVE",
        title: `${DEMO_TAG} Earned Leave: ${formatYmd(daysOffset(4))} to ${formatYmd(daysOffset(5))} (2 days)`,
        status: "PENDING",
        adminRemarks: null,
        createdAt: daysOffset(-1, 15, 30),
        requestedDataJson: JSON.stringify({
          leaveType: "Earned Leave",
          fromDate: formatYmd(daysOffset(4)),
          toDate: formatYmd(daysOffset(5)),
          daysCount: 2,
          reason: `${DEMO_TAG} Personal bank & passport appointment; substitution arranged.`,
          substituteTeacherName: user.fullName || "Sumit Kumar",
          handoverNotes: "Cover Unit 3 normalization slides for Sem 3 Sec B.",
          teacherId: colleagueTeacher.id,
          teacherName: colleagueTeacher.user.fullName || "Prof. Soma Shekar",
        }),
      });
    }

    await prisma.approvalRequest.createMany({ data: leaveApprovalRows, skipDuplicates: true });

    // -----------------------------------------------------------------------
    // 12. Communication: Announcements, Notifications & Faculty Queries
    // -----------------------------------------------------------------------
    const notifDefs = [
      {
        key: "ann-1",
        title: `${DEMO_TAG} IA-2 DBMS Lab Viva & Record Submission Schedule`,
        message: "All CSE 3rd Sem Sec B students must submit signed lab journals by Friday 4:00 PM in CS Lab-2.",
        category: "ANNOUNCEMENT",
        audienceRole: "ALL",
        offset: -3,
        isRead: true,
      },
      {
        key: "ann-2",
        title: `${DEMO_TAG} Remedial Coaching for Attendance <75% Cohort`,
        message: "Extra problem-solving sessions for Data Structures (CS301) will run every Saturday 11:10 AM in CSE-301.",
        category: "ANNOUNCEMENT",
        audienceRole: "STUDENT",
        offset: -2,
        isRead: false,
      },
      {
        key: "ann-3",
        title: `${DEMO_TAG} Department Faculty Syllabus Audit & IA Moderation`,
        message: "Faculty are requested to lock IA-1 marks sheets and update daily logbook progress before Monday.",
        category: "ANNOUNCEMENT",
        audienceRole: "TEACHER",
        offset: -1,
        isRead: false,
      },
      {
        key: "ann-4",
        title: `${DEMO_TAG} Parent-Teacher Interaction (PTI) — Odd Semester`,
        message: "Parents of B.Tech CSE 3rd Sem Section A are invited for progress review this Saturday 10:00 AM–1:00 PM.",
        category: "ANNOUNCEMENT",
        audienceRole: "PARENT",
        offset: 0,
        isRead: false,
      },
      {
        key: "notif-tt",
        title: `${DEMO_TAG} Timetable Update: Lab Room Reassigned to CS Lab-2`,
        message: "Thursday 09:00 AM DBMS & SQL Lab batch B shifted to CS Lab-2 (2nd Floor Tech Block).",
        category: "TIMETABLE",
        audienceRole: "TEACHER",
        offset: -1,
        isRead: false,
      },
      {
        key: "notif-ia",
        title: `${DEMO_TAG} IA-3 Marks Sheet Returned for Verification`,
        message: "HOD requested verification of absent entries for Roll No AIT26MA304 & AIT26MA311.",
        category: "ASSESSMENT",
        audienceRole: "TEACHER",
        offset: -2,
        isRead: false,
      },
      {
        key: "notif-leave",
        title: `${DEMO_TAG} Casual Leave Approved`,
        message: "Your 2-day Casual Leave application was approved by the Principal.",
        category: "LEAVE",
        audienceRole: "TEACHER",
        offset: -21,
        isRead: true,
      },
    ];

    await prisma.notification.createMany({
      data: notifDefs.map((n) => ({
        id: demoUuid(n.key),
        institutionId: instId,
        title: n.title,
        message: n.message,
        category: n.category,
        audienceRole: n.audienceRole,
        createdAt: daysOffset(n.offset, 10, 0),
      })),
      skipDuplicates: true,
    });

    await prisma.notificationRecipient.createMany({
      data: notifDefs.map((n) => ({
        id: demoUuid(`nrec-${n.key}`),
        notificationId: demoUuid(n.key),
        userId: user.id,
        isRead: n.isRead,
        readAt: n.isRead ? daysOffset(n.offset, 15, 0) : null,
      })),
      skipDuplicates: true,
    });

    // Faculty Queries to Admin (Tab 3 of Communication)
    await prisma.approvalRequest.createMany({
      data: [
        {
          id: demoUuid("fq-1"),
          institutionId: instId,
          userId: user.id,
          requestType: "FACULTY_QUERY",
          title: `${DEMO_TAG} Request for PostgreSQL 16 Upgrade in CS Lab-2`,
          status: "RESOLVED",
          adminRemarks: "IT Systems team has upgraded all 40 workstations in CS Lab-2.",
          reviewedAt: daysOffset(-4, 17, 0),
          createdAt: daysOffset(-6, 11, 0),
          requestedDataJson: JSON.stringify({
            category: "INFRASTRUCTURE",
            description: "Need PostgreSQL 16 client tools and pgAdmin 4 installed before IA-2 DBMS Lab Viva.",
            role: "FACULTY",
            priority: "HIGH",
            history: [
              {
                action: "SUBMITTED",
                actor: user.fullName || "Sumit Kumar",
                status: "PENDING",
                remarks: "Query submitted to institution administration.",
                timestamp: daysOffset(-6, 11, 0).toISOString(),
              },
              {
                action: "RESOLVED",
                actor: "Institution Admin",
                status: "RESOLVED",
                remarks: "IT Systems team has upgraded all 40 workstations in CS Lab-2.",
                timestamp: daysOffset(-4, 17, 0).toISOString(),
              },
            ],
          }),
        },
        {
          id: demoUuid("fq-2"),
          institutionId: instId,
          userId: user.id,
          requestType: "FACULTY_QUERY",
          title: `${DEMO_TAG} Smartboard Projector Calibration in CSE-301`,
          status: "PENDING",
          adminRemarks: null,
          createdAt: daysOffset(-1, 13, 0),
          requestedDataJson: JSON.stringify({
            category: "INFRASTRUCTURE",
            description: "Projector HDMI splitter in CSE-301 shows intermittent flicker during morning lectures.",
            role: "FACULTY",
            priority: "NORMAL",
            history: [
              {
                action: "SUBMITTED",
                actor: user.fullName || "Sumit Kumar",
                status: "PENDING",
                remarks: "Query submitted to institution administration.",
                timestamp: daysOffset(-1, 13, 0).toISOString(),
              },
            ],
          }),
        },
      ],
      skipDuplicates: true,
    });

    // -----------------------------------------------------------------------
    // 13. Results Tracker & Exam Invigilation Duties (ExamSchedule, ExamSlot, ExamResult)
    // -----------------------------------------------------------------------
    const examScheduleId = demoUuid("exam-sched-odd-2026");
    await prisma.examSchedule.createMany({
      data: [
        {
          id: examScheduleId,
          institutionId: instId,
          academicYearId: academicYear.id,
          semester: 1,
          title: `${DEMO_TAG} Odd Semester End-Term Examinations`,
          examType: "FINAL",
          startDate: daysOffset(10, 9, 0),
          endDate: daysOffset(22, 17, 0),
          isPublished: false,
        },
      ],
      skipDuplicates: true,
    });

    await prisma.examSlot.createMany({
      data: [
        {
          id: demoUuid("exam-slot-1"),
          examScheduleId,
          subjectCode: subjects["sub-cs301"].code,
          subjectName: subjects["sub-cs301"].name,
          examDate: daysOffset(10, 9, 30),
          startTime: "09:30",
          endTime: "12:30",
          roomNumber: "Exam Hall A-204",
        },
        {
          id: demoUuid("exam-slot-2"),
          examScheduleId,
          subjectCode: subjects["sub-cs302l"].code,
          subjectName: subjects["sub-cs302l"].name,
          examDate: daysOffset(13, 14, 0),
          startTime: "14:00",
          endTime: "17:00",
          roomNumber: "CS Lab-2",
        },
        {
          id: demoUuid("exam-slot-3"),
          examScheduleId,
          subjectCode: subjects["sub-ma301"].code,
          subjectName: subjects["sub-ma301"].name,
          examDate: daysOffset(16, 9, 30),
          startTime: "09:30",
          endTime: "12:30",
          roomNumber: "Exam Hall B-102",
        },
      ],
      skipDuplicates: true,
    });

    const examResultRows: any[] = [];
    for (let i = 0; i < seededStudents["sem1-a"].length; i++) {
      const st = seededStudents["sem1-a"][i];
      const internal = 18 + ((i * 3) % 12); // /30
      const external = i === 1 ? 21 : 34 + ((i * 5) % 35); // /70
      const total = internal + external;
      const grade =
        total >= 90 ? "A+" : total >= 80 ? "A" : total >= 70 ? "B+" : total >= 60 ? "B" : total >= 45 ? "C" : "RA";
      const gp = grade === "A+" ? 10 : grade === "A" ? 9 : grade === "B+" ? 8 : grade === "B" ? 7 : grade === "C" ? 6 : 0;
      examResultRows.push({
        id: demoUuid(`exam-res-cs301-${st.rollNumber}`),
        institutionId: instId,
        examScheduleId,
        studentId: st.id,
        subjectId: subjects["sub-cs301"].id,
        internalMarks: internal,
        externalMarks: external,
        totalMarks: total,
        maxMarks: 100,
        grade,
        gradePoint: gp,
        credits: 4,
        isPassed: grade !== "RA",
        isSupplementary: false,
        attemptNumber: 1,
        publishedAt: daysOffset(-2, 16, 0),
      });
    }
    await prisma.examResult.createMany({ data: examResultRows, skipDuplicates: true });

    // -----------------------------------------------------------------------
    // 14. Mentoring (10 mentees with sessions, action items & confidential notes)
    // -----------------------------------------------------------------------
    const mentorTopics = [
      "Attendance recovery plan & remedial lab schedule",
      "Time management for Data Structures & competitive coding",
      "Mid-semester IA performance & study group pairing",
      "Internship preparation & GitHub portfolio review",
      "Balancing hackathon participation with regular classes",
      "Elective selection & career track counselling",
      "Lab journal completion & SQL query optimization",
      "Exam anxiety strategies & past-paper practice",
      "Mini-project architecture review & milestone tracking",
      "Academic goal setting & parent progress alignment",
    ];

    const mentoringRows: any[] = [];
    for (let i = 0; i < 10; i++) {
      const st = seededStudents["sem1-a"][i];
      mentoringRows.push({
        id: demoUuid(`mentor-pub-${i + 1}`),
        institutionId: instId,
        studentId: st.id,
        mentorTeacherId: teacher.id,
        sessionDate: daysOffset(-(i + 2), 15, 0),
        topicsDiscussed: `${DEMO_TAG} ${mentorTopics[i]}`,
        studentActionItems: JSON.stringify([
          "Attend all morning CS301 & CS302L sessions for next 2 weeks",
          "Complete Unit 3 practice problems before Friday",
        ]),
        followUpDate: daysOffset(7 + i, 15, 0),
        isPrivateNote: false,
        mentorNotes:
          i < 3
            ? "Student flagged under attendance warning (<75%). Parent informed during weekly follow-up."
            : "Good academic progress; encouraged to participate in coding club.",
        createdAt: daysOffset(-(i + 2), 15, 30),
      });

      if (i < 3) {
        mentoringRows.push({
          id: demoUuid(`mentor-priv-${i + 1}`),
          institutionId: instId,
          studentId: st.id,
          mentorTeacherId: teacher.id,
          sessionDate: daysOffset(-(i + 1), 16, 0),
          topicsDiscussed: `${DEMO_TAG} Confidential Welfare & Commute Follow-up`,
          studentActionItems: null,
          followUpDate: null,
          isPrivateNote: true,
          mentorNotes:
            "Confidential: Student had long hostel-to-campus commute delays; advised morning bus route change and extra lab support.",
          createdAt: daysOffset(-(i + 1), 16, 15),
        });
      }
    }
    await prisma.mentoringRecord.createMany({ data: mentoringRows, skipDuplicates: true });

    // -----------------------------------------------------------------------
    // 15. Campus Duties (3 duties: 2 upcoming active, 1 completed)
    // -----------------------------------------------------------------------
    await prisma.approvalRequest.createMany({
      data: [
        {
          id: demoUuid("campus-duty-1"),
          institutionId: instId,
          userId: user.id,
          requestType: "CAMPUS_DUTY",
          title: `${DEMO_TAG} End-Sem Exam Hall Invigilation (CSE 3rd Sem)`,
          status: "ACTIVE",
          createdAt: daysOffset(-2, 9, 0),
          requestedDataJson: JSON.stringify({
            dutyType: "Exam Invigilation",
            location: "Exam Hall A-204, Academic Block A",
            date: formatYmd(daysOffset(10)),
            startTime: "09:15 AM",
            endTime: "12:45 PM",
            assignedBy: "Controller of Examinations",
          }),
        },
        {
          id: demoUuid("campus-duty-2"),
          institutionId: instId,
          userId: user.id,
          requestType: "CAMPUS_DUTY",
          title: `${DEMO_TAG} Aarohan TechFest 2026 — Project Expo Jury`,
          status: "ACTIVE",
          createdAt: daysOffset(-1, 10, 0),
          requestedDataJson: JSON.stringify({
            dutyType: "Institutional Event",
            location: "Main Auditorium & Innovation Atrium",
            date: formatYmd(daysOffset(14)),
            startTime: "10:00 AM",
            endTime: "04:00 PM",
            assignedBy: "Dean of Student Affairs",
          }),
        },
        {
          id: demoUuid("campus-duty-3"),
          institutionId: instId,
          userId: user.id,
          requestType: "CAMPUS_DUTY",
          title: `${DEMO_TAG} Mid-Term DBMS Lab Moderation & Discipline Round`,
          status: "COMPLETED",
          reviewedAt: daysOffset(-8, 17, 0),
          createdAt: daysOffset(-10, 9, 0),
          requestedDataJson: JSON.stringify({
            dutyType: "Lab Moderation",
            location: "CS Lab-2, Tech Block",
            date: formatYmd(daysOffset(-8)),
            startTime: "02:00 PM",
            endTime: "04:30 PM",
            assignedBy: "Principal Office",
          }),
        },
      ],
      skipDuplicates: true,
    });

    // -----------------------------------------------------------------------
    // Summary Counts for Target Institution
    // -----------------------------------------------------------------------
    const [
      subjectCount,
      studentCount,
      enrollmentCount,
      timetableCount,
      attendanceCount,
      assessmentCount,
      assignmentCount,
      assignmentSubCount,
      materialCount,
      quizCount,
      quizQCount,
      quizAttCount,
      examSchedCount,
      examSlotCount,
      examResCount,
      mentoringCount,
      studentLogCount,
      notifCount,
      notifRecCount,
      approvalCount,
    ] = await Promise.all([
      prisma.subject.count({ where: { institutionId: instId } }),
      prisma.student.count({ where: { institutionId: instId } }),
      prisma.enrollment.count({ where: { institutionId: instId } }),
      prisma.timetableSlot.count({ where: { institutionId: instId, teacherId: teacher.id } }),
      prisma.attendanceRecord.count({ where: { institutionId: instId } }),
      prisma.assessmentRecord.count({ where: { institutionId: instId } }),
      prisma.assignment.count({ where: { institutionId: instId } }),
      prisma.assignmentSubmission.count({ where: { institutionId: instId } }),
      prisma.lmsCourseMaterial.count({ where: { institutionId: instId } }),
      prisma.quiz.count({ where: { institutionId: instId } }),
      prisma.quizQuestion.count({ where: { quiz: { institutionId: instId } } }),
      prisma.quizAttempt.count({ where: { institutionId: instId } }),
      prisma.examSchedule.count({ where: { institutionId: instId } }),
      prisma.examSlot.count({ where: { examSchedule: { institutionId: instId } } }),
      prisma.examResult.count({ where: { institutionId: instId } }),
      prisma.mentoringRecord.count({ where: { institutionId: instId, mentorTeacherId: teacher.id } }),
      prisma.logBookEntry.count({ where: { institutionId: instId } }),
      prisma.notification.count({ where: { institutionId: instId } }),
      prisma.notificationRecipient.count({ where: { userId: user.id } }),
      prisma.approvalRequest.count({ where: { institutionId: instId } }),
    ]);

    console.log("\n=== Demo Seed Complete (Institution-Scoped Totals) ===");
    console.table({
      subjects: subjectCount,
      students: studentCount,
      enrollments: enrollmentCount,
      teacherTimetableSlots: timetableCount,
      attendanceRecords: attendanceCount,
      assessmentRecords: assessmentCount,
      assignments: assignmentCount,
      assignmentSubmissions: assignmentSubCount,
      lmsCourseMaterials: materialCount,
      quizzes: quizCount,
      quizQuestions: quizQCount,
      quizAttempts: quizAttCount,
      examSchedules: examSchedCount,
      examSlots: examSlotCount,
      examResults: examResCount,
      mentoringRecords: mentoringCount,
      studentLogBookEntries: studentLogCount,
      notifications: notifCount,
      teacherNotificationRecipients: notifRecCount,
      approvalRequests: approvalCount,
    });
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

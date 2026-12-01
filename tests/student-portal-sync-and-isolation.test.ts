import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { NextRequest } from "next/server";

process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-jwt-secret-key-minimum-32-characters-long-12345";

import fs from "node:fs";
import path from "node:path";
import db from "../lib/db";
import { signToken } from "../lib/auth/jwt";
import {
  amountInWordsINR,
  buildStudentFeeProjection,
  buildStudentProfileProjection,
  cleanPortalText,
  formatPortalValue,
  parseConcessionsFromAuditLogs,
} from "../lib/utils/student-portal";
import {
  applyFeeConcession,
  createFeeInvoice,
  recordFeePayment,
  updateStudent,
} from "../lib/services/institution-admin.service";
import { GET as getStudentProfile } from "../app/api/student/profile/route";
import { GET as getStudentDashboard } from "../app/api/student/dashboard/route";
import { GET as getStudentFees } from "../app/api/student/fees/route";
import { GET as getStudentReceipt } from "../app/api/student/fees/receipt/route";
import { GET as getStudentInvoice } from "../app/api/student/fees/invoice/route";
import {
  GET as getAdminStudents,
  POST as postAdminStudent,
  PUT as putAdminStudent,
  DELETE as deleteAdminStudent,
} from "../app/api/admin/students/route";
import { GET as getAdminFees, POST as postAdminFee } from "../app/api/admin/fees/route";

const INST_A = "11111111-1111-4111-8111-111111111111";
const INST_B = "22222222-2222-4222-8222-222222222222";
const COURSE_1 = "33333333-3333-4333-8333-333333333333";
const COURSE_2 = "44444444-4444-4444-8444-444444444444";
const AY_1 = "55555555-5555-4555-8555-555555555555";
const AY_2 = "66666666-6666-4666-8666-666666666666";
const STU_A1 = "77777777-7777-4777-8777-777777777771";
const STU_A2 = "77777777-7777-4777-8777-777777777772";
const STU_B1 = "88888888-8888-4888-8888-888888888881";

interface DbBackup {
  transaction: any;
  executeRaw: any;
  queryRaw: any;
  institution: Record<string, any>;
  platformInstitution: Record<string, any>;
  institutionBranding: Record<string, any>;
  platformSetting: Record<string, any>;
  user: Record<string, any>;
  student: Record<string, any>;
  course: Record<string, any>;
  academicYear: Record<string, any>;
  enrollment: Record<string, any>;
  guardianLink: Record<string, any>;
  feeInvoice: Record<string, any>;
  feePayment: Record<string, any>;
  feeReceipt: Record<string, any>;
  auditLog: Record<string, any>;
  attendanceRecord: Record<string, any>;
  timetableSlot: Record<string, any>;
  examSchedule: Record<string, any>;
  assignment: Record<string, any>;
  notification: Record<string, any>;
  notificationRecipient: Record<string, any>;
  examResult: Record<string, any>;
}

const dbAny = db as any;
let backup: DbBackup;

function makeInMemoryStore() {
  const institutions = new Map<string, any>([
    [
      INST_A,
      {
        id: INST_A,
        name: "Aarohan PU & Degree College",
        code: "APDC",
        slug: "aarohan-college",
        address: "MG Road",
        city: "Bengaluru",
        state: "Karnataka",
        country: "India",
        phone: "080-22221111",
        email: "office@aarohan.edu.in",
        website: "https://aarohan.edu.in",
        logoUrl: null,
        status: "ACTIVE",
        subscriptionStatus: "ACTIVE",
        isActive: true,
      },
    ],
    [
      INST_B,
      {
        id: INST_B,
        name: "Bharath Institute of Technology",
        code: "BIT",
        slug: "bharath-tech",
        address: "Ring Road",
        city: "Mysuru",
        state: "Karnataka",
        country: "India",
        phone: "0821-2222111",
        email: "office@bit.edu.in",
        website: "https://bit.edu.in",
        logoUrl: null,
        status: "ACTIVE",
        subscriptionStatus: "ACTIVE",
        isActive: true,
      },
    ],
  ]);

  const courses = new Map<string, any>([
    [COURSE_1, { id: COURSE_1, institutionId: INST_A, code: "PU-PCMB", name: "I PU Science PCMB", department: "Pre-University Science" }],
    [COURSE_2, { id: COURSE_2, institutionId: INST_A, code: "BCA-GEN", name: "Bachelor of Computer Applications", department: "Computer Science" }],
  ]);

  const academicYears = new Map<string, any>([
    [AY_1, { id: AY_1, institutionId: INST_A, name: "2025-26", isCurrent: false }],
    [AY_2, { id: AY_2, institutionId: INST_A, name: "2026-27", isCurrent: true }],
  ]);

  const users = new Map<string, any>([
    [
      "usr-stu-a1",
      {
        id: "usr-stu-a1",
        institutionId: INST_A,
        email: "chaithanya@aarohan.edu.in",
        phone: "9845001122",
        fullName: "Chaithanya R",
        avatarUrl: "https://cdn.example.com/photos/chaithanya.jpg",
        role: "STUDENT",
        isActive: true,
        status: "ACTIVE",
        passwordHash: "$2b$10$mockhash",
      },
    ],
    [
      "usr-stu-a2",
      {
        id: "usr-stu-a2",
        institutionId: INST_A,
        email: "chaithanya.s@aarohan.edu.in",
        phone: "9845009999",
        fullName: "Chaithanya R",
        avatarUrl: null,
        role: "STUDENT",
        isActive: true,
        status: "ACTIVE",
        passwordHash: "$2b$10$mockhash2",
      },
    ],
    [
      "usr-stu-b1",
      {
        id: "usr-stu-b1",
        institutionId: INST_B,
        email: "rohan@bit.edu.in",
        phone: "9900112233",
        fullName: "Rohan Verma",
        avatarUrl: null,
        role: "STUDENT",
        isActive: true,
        status: "ACTIVE",
        passwordHash: "$2b$10$mockhash3",
      },
    ],
  ]);

  const students = new Map<string, any>([
    [
      STU_A1,
      {
        id: STU_A1,
        institutionId: INST_A,
        userId: "usr-stu-a1",
        firstName: "Chaithanya",
        lastName: "R",
        fullName: "Chaithanya R",
        rollNumber: "PU26-001",
        admissionNumber: "SATS-100024581",
        studentUniqueId: "UID-A1",
        email: "chaithanya@aarohan.edu.in",
        institutionalEmail: "chaithanya@aarohan.edu.in",
        phone: "9845001122",
        dateOfBirth: new Date("2009-04-12T00:00:00.000Z"),
        dob: new Date("2009-04-12T00:00:00.000Z"),
        gender: "FEMALE",
        bloodGroup: "TO BE UPDATED",
        category: "NA",
        emergencyPhone: "TBG",
        emergencyContact: null,
        addressLine: "12 MG Road",
        city: "Bengaluru",
        state: "Karnataka",
        postalCode: "560001",
        admissionDate: new Date("2025-06-01T00:00:00.000Z"),
        batch: "2025-27",
        currentCourseId: COURSE_1,
        currentAcademicYearId: AY_1,
        currentClassId: null,
        currentSectionId: null,
        currentDepartmentId: null,
        currentDivisionId: null,
        currentSemester: 1,
        currentSection: "A",
        status: "ACTIVE",
      },
    ],
    [
      STU_A2,
      {
        id: STU_A2,
        institutionId: INST_A,
        userId: "usr-stu-a2",
        firstName: "Chaithanya",
        lastName: "R",
        fullName: "Chaithanya R",
        rollNumber: "PU26-099",
        admissionNumber: "SATS-999888777",
        studentUniqueId: "UID-A2",
        email: "chaithanya.s@aarohan.edu.in",
        phone: "9845009999",
        dateOfBirth: new Date("2008-11-20T00:00:00.000Z"),
        dob: new Date("2008-11-20T00:00:00.000Z"),
        gender: "MALE",
        bloodGroup: null,
        category: null,
        currentCourseId: COURSE_2,
        currentAcademicYearId: AY_2,
        currentSemester: 3,
        currentSection: "B",
        status: "ACTIVE",
      },
    ],
    [
      STU_B1,
      {
        id: STU_B1,
        institutionId: INST_B,
        userId: "usr-stu-b1",
        firstName: "Rohan",
        lastName: "Verma",
        fullName: "Rohan Verma",
        rollNumber: "BIT-01",
        admissionNumber: "BIT-ADM-01",
        email: "rohan@bit.edu.in",
        phone: "9900112233",
        dateOfBirth: new Date("2007-02-02T00:00:00.000Z"),
        gender: "MALE",
        currentSemester: 1,
        currentSection: "A",
        status: "ACTIVE",
      },
    ],
  ]);

  const guardianLinks = new Map<string, any>([
    [
      "gl-a1",
      {
        id: "gl-a1",
        institutionId: INST_A,
        studentId: STU_A1,
        guardianAccountId: "ga-a1",
        relationship: "FATHER",
        isVerified: true,
        isPrimary: true,
        canAccessPortal: true,
        guardianAccount: {
          id: "ga-a1",
          fullName: "Rajesh Kumar",
          phone: "9845001100",
          relationship: "FATHER",
          occupation: "Engineer",
          user: { email: "rajesh@example.com", phone: "9845001100" },
        },
      },
    ],
  ]);

  const enrollments = new Map<string, any>([
    [
      "enr-a1",
      {
        id: "enr-a1",
        institutionId: INST_A,
        studentId: STU_A1,
        courseId: COURSE_1,
        academicYearId: AY_1,
        classId: null,
        divisionId: null,
        semester: 1,
        section: "A",
        isPrimary: true,
        status: "ACTIVE",
        enrolledDate: new Date("2025-06-01T00:00:00.000Z"),
      },
    ],
  ]);

  const feeInvoices = new Map<string, any>([
    [
      "inv-a1",
      {
        id: "inv-a1",
        institutionId: INST_A,
        studentId: STU_A1,
        invoiceNumber: "INV-2026-00001",
        title: "Annual Tuition & Lab Fee 2026-27",
        totalAmount: 45000,
        paidAmount: 20000,
        outstandingAmount: 25000,
        dueDate: new Date("2026-07-15T00:00:00.000Z"),
        status: "PARTIAL",
        paidToPrincipal: 99999, // Simulated sensitive internal field to confirm stripping
        items: [
          { id: "item-1", description: "Tuition Fee", amount: 35000 },
          { id: "item-2", description: "Laboratory & Exam Fee", amount: 10000 },
        ],
      },
    ],
    [
      "inv-a2",
      {
        id: "inv-a2",
        institutionId: INST_A,
        studentId: STU_A2,
        invoiceNumber: "INV-2026-00002",
        title: "Other Student Invoice",
        totalAmount: 60000,
        paidAmount: 0,
        outstandingAmount: 60000,
        dueDate: new Date("2026-08-01T00:00:00.000Z"),
        status: "UNPAID",
        items: [{ id: "item-3", description: "Tuition Fee", amount: 60000 }],
      },
    ],
  ]);

  const feePayments = new Map<string, any>([
    [
      "pay-a1",
      {
        id: "pay-a1",
        institutionId: INST_A,
        invoiceId: "inv-a1",
        studentId: STU_A1,
        amount: 20000,
        paymentMethod: "UPI",
        transactionRef: "UPI-2026-88441",
        gatewayOrderId: "ORD-88441",
        status: "SUCCESS",
        backendVerified: true,
        verifiedAt: new Date("2026-06-10T10:30:00.000Z"),
        createdAt: new Date("2026-06-10T10:30:00.000Z"),
      },
    ],
  ]);

  const feeReceipts = new Map<string, any>([
    [
      "REC-2026-00001",
      {
        id: "rec-a1",
        institutionId: INST_A,
        feePaymentId: "pay-a1",
        receiptNumber: "REC-2026-00001",
        issuedDate: new Date("2026-06-10T10:30:00.000Z"),
        amountPaid: 20000,
        paymentMode: "UPI",
        pdfUrl: null,
      },
    ],
  ]);

  const auditLogs: any[] = [
    {
      id: "aud-conc-a1",
      institutionId: INST_A,
      action: "FEE_CONCESSION_APPLIED",
      entityType: "FEE_INVOICE",
      entityId: "inv-a1",
      newValuesJson: JSON.stringify({
        invoiceNumber: "INV-2026-00001",
        concessionAmount: 5000,
        reason: "Merit scholarship waiver",
      }),
      createdAt: new Date("2026-06-05T09:00:00.000Z"),
    },
    {
      id: "aud-conc-a2-other",
      institutionId: INST_A,
      action: "FEE_CONCESSION_APPLIED",
      entityType: "FEE_INVOICE",
      entityId: "inv-a2",
      newValuesJson: JSON.stringify({
        invoiceNumber: "INV-2026-00002",
        concessionAmount: 15000,
        reason: "CONFIDENTIAL_OTHER_STUDENT_WAIVER",
      }),
      createdAt: new Date("2026-06-06T09:00:00.000Z"),
    },
  ];

  const hydrateStudent = (s: any) => {
    if (!s) return null;
    const stuEnrs = Array.from(enrollments.values())
      .filter((e) => e.studentId === s.id)
      .map((e) => ({
        ...e,
        course: e.courseId ? courses.get(e.courseId) || null : null,
        academicYear: e.academicYearId ? academicYears.get(e.academicYearId) || null : null,
        class: null,
        division: null,
      }));

    return {
      ...s,
      institution: institutions.get(s.institutionId) || null,
      user: s.userId ? users.get(s.userId) || null : null,
      currentCourse: s.currentCourseId ? courses.get(s.currentCourseId) || null : null,
      currentAcademicYear: s.currentAcademicYearId ? academicYears.get(s.currentAcademicYearId) || null : null,
      currentClass: null,
      currentDepartment: null,
      currentDivision: null,
      documents: [],
      guardianLinks: Array.from(guardianLinks.values()).filter((g) => g.studentId === s.id),
      enrollments: stuEnrs,
    };
  };

  return {
    institutions,
    courses,
    academicYears,
    users,
    students,
    guardianLinks,
    enrollments,
    feeInvoices,
    feePayments,
    feeReceipts,
    auditLogs,
    hydrateStudent,
  };
}

let store: ReturnType<typeof makeInMemoryStore>;

beforeEach(() => {
  store = makeInMemoryStore();
  backup = {
    transaction: dbAny.$transaction,
    executeRaw: dbAny.$executeRaw,
    queryRaw: dbAny.$queryRaw,
    institution: { findUnique: dbAny.institution.findUnique },
    platformInstitution: { findUnique: dbAny.platformInstitution.findUnique },
    institutionBranding: { findUnique: dbAny.institutionBranding.findUnique },
    platformSetting: {
      findUnique: dbAny.platformSetting.findUnique,
      findMany: dbAny.platformSetting.findMany,
      upsert: dbAny.platformSetting.upsert,
    },
    user: {
      findUnique: dbAny.user.findUnique,
      findFirst: dbAny.user.findFirst,
      findMany: dbAny.user.findMany,
      update: dbAny.user.update,
    },
    student: {
      findFirst: dbAny.student.findFirst,
      findUnique: dbAny.student.findUnique,
      findMany: dbAny.student.findMany,
      update: dbAny.student.update,
    },
    course: { findFirst: dbAny.course.findFirst },
    academicYear: { findFirst: dbAny.academicYear.findFirst },
    enrollment: { findFirst: dbAny.enrollment.findFirst, update: dbAny.enrollment.update },
    guardianLink: { findFirst: dbAny.guardianLink.findFirst },
    feeInvoice: {
      findMany: dbAny.feeInvoice.findMany,
      findFirst: dbAny.feeInvoice.findFirst,
      count: dbAny.feeInvoice.count,
      create: dbAny.feeInvoice.create,
      update: dbAny.feeInvoice.update,
    },
    feePayment: {
      findMany: dbAny.feePayment.findMany,
      findFirst: dbAny.feePayment.findFirst,
      create: dbAny.feePayment.create,
    },
    feeReceipt: {
      findFirst: dbAny.feeReceipt.findFirst,
      count: dbAny.feeReceipt.count,
      create: dbAny.feeReceipt.create,
    },
    auditLog: { findMany: dbAny.auditLog.findMany, create: dbAny.auditLog.create },
    attendanceRecord: { findMany: dbAny.attendanceRecord.findMany },
    timetableSlot: { findMany: dbAny.timetableSlot.findMany },
    examSchedule: { findMany: dbAny.examSchedule.findMany },
    assignment: { findMany: dbAny.assignment.findMany },
    notification: { create: dbAny.notification.create },
    notificationRecipient: { findMany: dbAny.notificationRecipient.findMany },
    examResult: { findMany: dbAny.examResult.findMany },
  };

  const platformSettings = new Map<string, any>();

  dbAny.institution.findUnique = async ({ where }: any) => store.institutions.get(where.id) || null;
  dbAny.platformInstitution.findUnique = async () => null;
  dbAny.institutionBranding.findUnique = async () => null;
  dbAny.platformSetting.findUnique = async ({ where }: any) => platformSettings.get(where.key) || null;
  dbAny.platformSetting.findMany = async ({ where }: any) =>
    Array.from(platformSettings.values()).filter((p) => !where?.key?.in || where.key.in.includes(p.key));
  dbAny.platformSetting.upsert = async ({ where, create, update }: any) => {
    const existing = platformSettings.get(where.key);
    const next = existing ? { ...existing, ...update } : { ...create };
    platformSettings.set(where.key, next);
    return next;
  };
  dbAny.user.findUnique = async ({ where }: any) => store.users.get(where.id) || null;
  dbAny.user.findFirst = async ({ where }: any) => {
    for (const u of store.users.values()) {
      if (where?.email && u.email === where.email && where?.NOT?.id !== u.id) return u;
    }
    return null;
  };
  dbAny.user.findMany = async () => [];
  dbAny.user.update = async ({ where, data }: any) => {
    const existing = store.users.get(where.id);
    if (!existing) throw new Error("User not found");
    const updated = { ...existing, ...data };
    store.users.set(where.id, updated);
    return updated;
  };
  dbAny.student.findFirst = async ({ where }: any) => {
    for (const s of store.students.values()) {
      if (where?.id && s.id !== where.id) continue;
      if (where?.institutionId && s.institutionId !== where.institutionId) continue;
      if (where?.userId && s.userId !== where.userId) continue;
      if (where?.rollNumber && s.rollNumber !== where.rollNumber) continue;
      if (where?.NOT?.id && s.id === where.NOT.id) continue;
      return store.hydrateStudent(s);
    }
    return null;
  };
  dbAny.student.findUnique = async ({ where }: any) => store.hydrateStudent(store.students.get(where.id));
  dbAny.student.findMany = async ({ where }: any) =>
    Array.from(store.students.values())
      .filter((s) => (!where?.institutionId || s.institutionId === where.institutionId))
      .map(store.hydrateStudent);
  dbAny.student.update = async ({ where, data }: any) => {
    const existing = store.students.get(where.id);
    if (!existing) throw new Error("Student not found");
    const updated = { ...existing, ...data };
    store.students.set(where.id, updated);
    return store.hydrateStudent(updated);
  };
  dbAny.course.findFirst = async ({ where }: any) => {
    const c = store.courses.get(where?.id);
    return c && c.institutionId === where?.institutionId ? c : null;
  };
  dbAny.academicYear.findFirst = async ({ where }: any) => {
    const ay = store.academicYears.get(where?.id);
    return ay && ay.institutionId === where?.institutionId ? ay : null;
  };
  dbAny.enrollment.findFirst = async ({ where }: any) => {
    for (const e of store.enrollments.values()) {
      if (where?.studentId && e.studentId !== where.studentId) continue;
      if (where?.institutionId && e.institutionId !== where.institutionId) continue;
      if (where?.status && e.status !== where.status) continue;
      return e;
    }
    return null;
  };
  dbAny.enrollment.update = async ({ where, data }: any) => {
    const e = store.enrollments.get(where.id);
    if (!e) throw new Error("Enrollment not found");
    const updated = { ...e, ...data };
    store.enrollments.set(where.id, updated);
    return updated;
  };
  dbAny.guardianLink.findFirst = async ({ where }: any) => {
    for (const gl of store.guardianLinks.values()) {
      if (where?.studentId && gl.studentId !== where.studentId) continue;
      return gl;
    }
    return null;
  };
  dbAny.feeInvoice.findMany = async ({ where }: any) =>
    Array.from(store.feeInvoices.values()).filter(
      (inv) =>
        (!where?.institutionId || inv.institutionId === where.institutionId) &&
        (!where?.studentId || inv.studentId === where.studentId)
    );
  dbAny.feeInvoice.findFirst = async ({ where }: any) => {
    for (const inv of store.feeInvoices.values()) {
      if (where?.id && inv.id !== where.id) continue;
      if (where?.invoiceNumber && inv.invoiceNumber !== where.invoiceNumber) continue;
      if (where?.institutionId && inv.institutionId !== where.institutionId) continue;
      return { ...inv, enrollment: null, student: store.hydrateStudent(store.students.get(inv.studentId)) };
    }
    return null;
  };
  dbAny.feeInvoice.count = async ({ where }: any) =>
    Array.from(store.feeInvoices.values()).filter((i) => !where?.institutionId || i.institutionId === where.institutionId).length;
  dbAny.feeInvoice.create = async ({ data }: any) => {
    const id = `inv-${store.feeInvoices.size + 10}`;
    const rec = {
      id,
      institutionId: data.institutionId,
      studentId: data.studentId,
      invoiceNumber: data.invoiceNumber,
      title: data.title,
      totalAmount: data.totalAmount,
      paidAmount: 0,
      outstandingAmount: data.outstandingAmount,
      dueDate: data.dueDate,
      status: data.status || "UNPAID",
      items: (data.items?.create || []).map((it: any, idx: number) => ({ id: `${id}-it-${idx}`, ...it })),
    };
    store.feeInvoices.set(id, rec);
    return rec;
  };
  dbAny.feeInvoice.update = async ({ where, data }: any) => {
    const inv = store.feeInvoices.get(where.id);
    if (!inv) throw new Error("Invoice not found");
    const updated = { ...inv, ...data };
    store.feeInvoices.set(where.id, updated);
    return updated;
  };
  dbAny.feePayment.findMany = async ({ where }: any) =>
    Array.from(store.feePayments.values())
      .filter(
        (p) =>
          (!where?.institutionId || p.institutionId === where.institutionId) &&
          (!where?.studentId || p.studentId === where.studentId)
      )
      .map((p) => {
        const inv = store.feeInvoices.get(p.invoiceId);
        const rec = Array.from(store.feeReceipts.values()).find((r) => r.feePaymentId === p.id) || null;
        return { ...p, receipt: rec, invoice: inv ? { invoiceNumber: inv.invoiceNumber, title: inv.title } : null };
      });
  dbAny.feePayment.findFirst = async ({ where }: any) => {
    for (const p of store.feePayments.values()) {
      if (where?.transactionRef && p.transactionRef !== where.transactionRef) continue;
      if (where?.institutionId && p.institutionId !== where.institutionId) continue;
      return p;
    }
    return null;
  };
  dbAny.feePayment.create = async ({ data }: any) => {
    const id = `pay-${store.feePayments.size + 10}`;
    const created = { id, createdAt: new Date(), ...data };
    store.feePayments.set(id, created);
    return created;
  };
  dbAny.feeReceipt.findFirst = async ({ where }: any) => {
    for (const rec of store.feeReceipts.values()) {
      if (where?.receiptNumber && rec.receiptNumber !== where.receiptNumber) continue;
      if (where?.feePaymentId && rec.feePaymentId !== where.feePaymentId) continue;
      if (where?.institutionId && rec.institutionId !== where.institutionId) continue;
      const payment = Array.from(store.feePayments.values()).find((p) => p.id === rec.feePaymentId);
      const inv = payment ? store.feeInvoices.get(payment.invoiceId) : null;
      const stu = payment ? store.hydrateStudent(store.students.get(payment.studentId)) : null;
      return {
        ...rec,
        feePayment: {
          ...payment,
          invoice: inv,
          student: stu,
        },
      };
    }
    return null;
  };
  dbAny.feeReceipt.count = async ({ where }: any) =>
    Array.from(store.feeReceipts.values()).filter((r) => !where?.institutionId || r.institutionId === where.institutionId).length;
  dbAny.feeReceipt.create = async ({ data }: any) => {
    const id = `rec-${store.feeReceipts.size + 10}`;
    const created = { id, issuedDate: new Date(), pdfUrl: null, ...data };
    store.feeReceipts.set(created.receiptNumber, created);
    return created;
  };
  dbAny.attendanceRecord.findMany = async () => [];
  dbAny.timetableSlot.findMany = async () => [];
  dbAny.examSchedule.findMany = async () => [];
  dbAny.assignment.findMany = async () => [];
  dbAny.notification.create = async ({ data }: any) => ({ id: "notif-1", ...data });
  dbAny.notificationRecipient.findMany = async () => [];
  dbAny.examResult.findMany = async () => [];
  dbAny.auditLog.findMany = async ({ where }: any) =>
    store.auditLogs.filter((log) => {
      if (where?.institutionId && log.institutionId !== where.institutionId) return false;
      if (where?.action && log.action !== where.action) return false;
      if (where?.entityType && log.entityType !== where.entityType) return false;
      if (where?.entityId?.in && !where.entityId.in.includes(log.entityId)) return false;
      return true;
    });
  dbAny.auditLog.create = async ({ data }: any) => {
    const entry = { id: `aud-${Date.now()}`, ...data, createdAt: new Date() };
    store.auditLogs.push(entry);
    return entry;
  };
  dbAny.$transaction = async (fn: any) => fn(dbAny);
  dbAny.$executeRaw = async (strings: any, ...values: any[]) => {
    const sqlText = Array.isArray(strings) ? strings.join(" ") : String(strings || "");
    if (sqlText.includes("INSERT INTO audit_logs")) {
      store.auditLogs.push({
        id: values[0],
        institutionId: values[1],
        userId: values[2],
        actorUserId: values[3],
        action: values[4],
        entityType: values[5],
        entityId: values[6],
        newValuesJson: values[7],
        createdAt: new Date(),
      });
    }
    return 1;
  };
  dbAny.$queryRaw = async (strings: any, ...values: any[]) => {
    const sqlText = Array.isArray(strings) ? strings.join(" ") : String(strings || "");
    if (sqlText.includes("platformStatus") && values[0] && store.institutions.has(values[0])) {
      return [
        {
          platformStatus: "ACTIVE",
          archivedAt: null,
          applicationStatus: "ACTIVE",
          applicationActive: true,
        },
      ];
    }
    return [];
  };
});

afterEach(() => {
  dbAny.$transaction = backup.transaction;
  dbAny.$executeRaw = backup.executeRaw;
  dbAny.$queryRaw = backup.queryRaw;
  Object.assign(dbAny.institution, backup.institution);
  Object.assign(dbAny.platformInstitution, backup.platformInstitution);
  Object.assign(dbAny.institutionBranding, backup.institutionBranding);
  Object.assign(dbAny.platformSetting, backup.platformSetting);
  Object.assign(dbAny.user, backup.user);
  Object.assign(dbAny.student, backup.student);
  Object.assign(dbAny.course, backup.course);
  Object.assign(dbAny.academicYear, backup.academicYear);
  Object.assign(dbAny.enrollment, backup.enrollment);
  Object.assign(dbAny.guardianLink, backup.guardianLink);
  Object.assign(dbAny.feeInvoice, backup.feeInvoice);
  Object.assign(dbAny.feePayment, backup.feePayment);
  Object.assign(dbAny.feeReceipt, backup.feeReceipt);
  Object.assign(dbAny.auditLog, backup.auditLog);
  Object.assign(dbAny.attendanceRecord, backup.attendanceRecord);
  Object.assign(dbAny.timetableSlot, backup.timetableSlot);
  Object.assign(dbAny.examSchedule, backup.examSchedule);
  Object.assign(dbAny.assignment, backup.assignment);
  Object.assign(dbAny.notification, backup.notification);
  Object.assign(dbAny.notificationRecipient, backup.notificationRecipient);
  Object.assign(dbAny.examResult, backup.examResult);
});

async function makeAuthRequest(url: string, sessionPayload: any, method = "GET", body?: any) {
  const userRecord = sessionPayload?.userId ? store.users.get(sessionPayload.userId) : null;
  const token = await signToken({
    ...sessionPayload,
    passwordHash: userRecord?.passwordHash || sessionPayload?.passwordHash || "$2b$10$mockhash",
  });
  return new NextRequest(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test("cleanPortalText and buildStudentProfileProjection treat placeholders as null without inventing defaults", () => {
  assert.equal(cleanPortalText("TO BE UPDATED"), null);
  assert.equal(cleanPortalText("TBG"), null);
  assert.equal(cleanPortalText("NA"), null);
  assert.equal(cleanPortalText("  N/A  "), null);
  assert.equal(cleanPortalText("   "), null);
  assert.equal(formatPortalValue("TBG"), "Not updated");
  assert.equal(formatPortalValue(null, "Not available"), "Not available");

  const projection = buildStudentProfileProjection(store.hydrateStudent(store.students.get(STU_A1)));
  assert.equal(projection.fullName, "Chaithanya R");
  assert.equal(projection.photoUrl, "https://cdn.example.com/photos/chaithanya.jpg");
  assert.equal(projection.admissionNumber, "SATS-100024581");
  assert.equal(projection.fatherName, "Rajesh Kumar");
  assert.equal(projection.phone, "9845001122");
  assert.equal(projection.bloodGroup, null);
  assert.equal(projection.category, null);
  assert.equal(projection.emergencyPhone, null);
  assert.equal(projection.enrolledCourse, "I PU Science PCMB");
  assert.equal(projection.courseCode, "PU-PCMB");
  assert.equal(projection.academicYear, "2025-26");
  assert.equal(projection.institutionName, "Aarohan PU & Degree College");
  assert.equal(
    buildStudentProfileProjection({
      guardianLinks: [
        {
          relationship: "MOTHER",
          isVerified: true,
          guardianAccount: { fullName: "Priya R" },
        },
      ],
    }).fatherName,
    null
  );
});

test("Admin updates mobile number, DOB, course, academic year, and section -> Student Portal reflects immediately", async () => {
  const updated = await updateStudent(INST_A, STU_A1, {
    phone: "9988776655",
    dateOfBirth: "2008-09-14",
    courseId: COURSE_2,
    academicYearId: AY_2,
    semester: 2,
    section: "C",
    bloodGroup: "B+",
    photoUrl: "https://cdn.example.com/photos/chaithanya-v2.jpg",
  });

  assert.ok(updated);

  const req = await makeAuthRequest("http://localhost/api/student/profile", {
    userId: "usr-stu-a1",
    email: "chaithanya@aarohan.edu.in",
    role: "STUDENT",
    institutionId: INST_A,
    institutionName: "Aarohan PU & Degree College",
    fullName: "Chaithanya R",
    studentId: STU_A1,
  });

  const res = await getStudentProfile(req);
  const json = await res.json();

  assert.equal(res.status, 200);
  assert.equal(json.success, true);
  assert.equal(json.data.profile.phone, "9988776655");
  assert.equal(json.data.user.phone, "9988776655");
  assert.equal(json.data.profile.photoUrl, "https://cdn.example.com/photos/chaithanya-v2.jpg");
  assert.equal(json.data.profile.bloodGroup, "B+");
  assert.equal(json.data.profile.enrolledCourse, "Bachelor of Computer Applications");
  assert.equal(json.data.profile.courseCode, "BCA-GEN");
  assert.equal(json.data.profile.academicYear, "2026-27");
  assert.equal(json.data.profile.semester, 2);
  assert.equal(json.data.profile.section, "C");
  assert.ok(String(json.data.profile.dateOfBirth).startsWith("2008-09-14"));
});

test("Duplicate student names resolve strictly by authenticated session.studentId without cross-student bleed", async () => {
  const req = await makeAuthRequest("http://localhost/api/student/profile", {
    userId: "usr-stu-a2",
    email: "chaithanya.s@aarohan.edu.in",
    role: "STUDENT",
    institutionId: INST_A,
    institutionName: "Aarohan PU & Degree College",
    fullName: "Chaithanya R",
    studentId: STU_A2,
  });

  const res = await getStudentProfile(req);
  const json = await res.json();

  assert.equal(res.status, 200);
  assert.equal(json.data.id, STU_A2);
  assert.equal(json.data.profile.admissionNumber, "SATS-999888777");
  assert.equal(json.data.profile.phone, "9845009999");
  assert.equal(json.data.profile.enrolledCourse, "Bachelor of Computer Applications");
  assert.notEqual(json.data.profile.admissionNumber, "SATS-100024581");
});

test("Student fees API computes totals, concessions, payments, amount-in-words, and strips paidToPrincipal", async () => {
  const req = await makeAuthRequest("http://localhost/api/student/fees", {
    userId: "usr-stu-a1",
    email: "chaithanya@aarohan.edu.in",
    role: "STUDENT",
    institutionId: INST_A,
    institutionName: "Aarohan PU & Degree College",
    fullName: "Chaithanya R",
    studentId: STU_A1,
  });

  const res = await getStudentFees(req);
  const json = await res.json();

  assert.equal(res.status, 200);
  assert.equal(json.success, true);
  assert.equal(json.data.summary.totalFees, 45000);
  assert.equal(json.data.summary.totalPaid, 20000);
  assert.equal(json.data.summary.totalOutstanding, 25000);
  assert.equal(json.data.summary.totalConcessions, 5000);
  assert.equal(json.data.summary.grossFees, 50000);
  assert.ok(String(json.data.summary.nextDueDate).startsWith("2026-07-15"));

  // Concessions strictly scoped to STU_A1 only
  assert.equal(json.data.concessions.length, 1);
  assert.equal(json.data.concessions[0].reason, "Merit scholarship waiver");
  assert.equal(
    json.data.concessions.some((c: any) => c.reason.includes("CONFIDENTIAL")),
    false
  );

  // Payment details & receipt URL
  assert.equal(json.data.payments.length, 1);
  assert.equal(json.data.payments[0].receiptNumber, "REC-2026-00001");
  assert.equal(json.data.payments[0].amountInWords, amountInWordsINR(20000));
  assert.ok(json.data.payments[0].receiptPdfUrl.includes("REC-2026-00001"));

  // Ensure internal columns never leak
  assert.equal("paidToPrincipal" in json.data.invoices[0], false);
  assert.equal(JSON.stringify(json).includes("paidToPrincipal"), false);
  assert.equal(JSON.stringify(json).includes("99999"), false);
});

test("Cross-student IDOR and cross-tenant isolation return 403 Forbidden across profile, fees, receipt, and invoice", async () => {
  const sessionA2 = {
    userId: "usr-stu-a2",
    email: "chaithanya.s@aarohan.edu.in",
    role: "STUDENT",
    institutionId: INST_A,
    institutionName: "Aarohan PU & Degree College",
    fullName: "Chaithanya R",
    studentId: STU_A2,
  };

  // Same-institution cross-student IDOR attempts
  const profileIdor = await getStudentProfile(
    await makeAuthRequest(`http://localhost/api/student/profile?studentId=${STU_A1}`, sessionA2)
  );
  assert.equal(profileIdor.status, 403);

  const feesIdor = await getStudentFees(
    await makeAuthRequest(`http://localhost/api/student/fees?studentId=${STU_A1}`, sessionA2)
  );
  assert.equal(feesIdor.status, 403);

  const receiptIdor = await getStudentReceipt(
    await makeAuthRequest(
      "http://localhost/api/student/fees/receipt?receiptNumber=REC-2026-00001",
      sessionA2
    )
  );
  assert.equal(receiptIdor.status, 403);

  const invoiceIdor = await getStudentInvoice(
    await makeAuthRequest(
      "http://localhost/api/student/fees/invoice?invoiceId=inv-a1",
      sessionA2
    )
  );
  assert.equal(invoiceIdor.status, 403);

  // Cross-tenant attempt by STU_B1 (Institution B) targeting STU_A1 (Institution A)
  const sessionB1 = {
    userId: "usr-stu-b1",
    email: "rohan@bit.edu.in",
    role: "STUDENT",
    institutionId: INST_B,
    institutionName: "Bharath Institute of Technology",
    fullName: "Rohan Verma",
    studentId: STU_B1,
  };

  const crossTenantProfile = await getStudentProfile(
    await makeAuthRequest(`http://localhost/api/student/profile?studentId=${STU_A1}`, sessionB1)
  );
  assert.equal(crossTenantProfile.status, 403);

  const crossTenantFees = await getStudentFees(
    await makeAuthRequest(`http://localhost/api/student/fees?studentId=${STU_A1}`, sessionB1)
  );
  assert.equal(crossTenantFees.status, 403);
});

test("Unauthenticated requests return 401 and Student role cannot call Admin PUT /api/admin/students", async () => {
  const unauthProfile = await getStudentProfile(new NextRequest("http://localhost/api/student/profile"));
  assert.equal(unauthProfile.status, 401);

  const unauthFees = await getStudentFees(new NextRequest("http://localhost/api/student/fees"));
  assert.equal(unauthFees.status, 401);

  const studentAdminEditReq = await makeAuthRequest(
    "http://localhost/api/admin/students",
    {
      userId: "usr-stu-a1",
      email: "chaithanya@aarohan.edu.in",
      role: "STUDENT",
      institutionId: INST_A,
      institutionName: "Aarohan PU & Degree College",
      fullName: "Chaithanya R",
      studentId: STU_A1,
    },
    "PUT",
    { id: STU_A1, phone: "1111111111" }
  );
  const blockedRes = await putAdminStudent(studentAdminEditReq);
  assert.equal(blockedRes.status, 403);
});

test("Downloadable fee invoice and receipt JSON endpoints work for authorized student", async () => {
  const sessionA1 = {
    userId: "usr-stu-a1",
    email: "chaithanya@aarohan.edu.in",
    role: "STUDENT",
    institutionId: INST_A,
    institutionName: "Aarohan PU & Degree College",
    fullName: "Chaithanya R",
    studentId: STU_A1,
  };

  const invRes = await getStudentInvoice(
    await makeAuthRequest("http://localhost/api/student/fees/invoice?invoiceId=inv-a1&format=json", sessionA1)
  );
  const invJson = await invRes.json();
  assert.equal(invRes.status, 200);
  assert.equal(invJson.data.invoiceNumber, "INV-2026-00001");
  assert.equal(invJson.data.outstandingAmount, 25000);
  assert.equal(invJson.data.student.admissionNumber, "SATS-100024581");

  const recRes = await getStudentReceipt(
    await makeAuthRequest("http://localhost/api/student/fees/receipt?receiptNumber=REC-2026-00001&format=json", sessionA1)
  );
  const recJson = await recRes.json();
  assert.equal(recRes.status, 200);
  assert.equal(recJson.data.receiptNumber, "REC-2026-00001");
  assert.equal(recJson.data.amountPaid, 20000);
  assert.equal(recJson.data.amountInWords, "Rupees Twenty Thousand Only");

  const invPdfRes = await getStudentInvoice(
    await makeAuthRequest("http://localhost/api/student/fees/invoice?invoiceId=inv-a1&format=pdf", sessionA1)
  );
  assert.equal(invPdfRes.status, 200);
  assert.equal(invPdfRes.headers.get("content-type"), "application/pdf");
  const invBuf = Buffer.from(await invPdfRes.arrayBuffer());
  assert.ok(invBuf.subarray(0, 5).toString("ascii").startsWith("%PDF-"));

  const recPdfRes = await getStudentReceipt(
    await makeAuthRequest("http://localhost/api/student/fees/receipt?receiptNumber=REC-2026-00001&format=pdf", sessionA1)
  );
  assert.equal(recPdfRes.status, 200);
  assert.equal(recPdfRes.headers.get("content-type"), "application/pdf");
  const recBuf = Buffer.from(await recPdfRes.arrayBuffer());
  assert.ok(recBuf.subarray(0, 5).toString("ascii").startsWith("%PDF-"));
});

test("Pure fee helpers safely handle empty invoices and newly created fees/payments", () => {
  const emptyProj = buildStudentFeeProjection({
    institutionName: "Demo Campus",
    student: { fullName: "Student One", status: "ACTIVE" },
    invoices: [],
    payments: [],
    concessions: [],
  });
  assert.equal(emptyProj.summary.totalFees, 0);
  assert.equal(emptyProj.summary.totalPaid, 0);
  assert.equal(emptyProj.summary.totalOutstanding, 0);
  assert.equal(emptyProj.summary.nextDueDate, null);
  assert.equal(amountInWordsINR(1.999), "Rupees Two Only");

  const concessions = parseConcessionsFromAuditLogs(
    [
      {
        id: "aud-1",
        entityId: "inv-other",
        newValuesJson: JSON.stringify({ concessionAmount: 10000, reason: "Other student" }),
        createdAt: new Date(),
      },
    ],
    [{ id: "inv-mine", invoiceNumber: "INV-1", title: "Tuition" }]
  );
  assert.equal(concessions.length, 0);
});

test("Admin updates fatherName, photoUrl, phone & semester -> both Profile and Dashboard reflect consistently on refresh", async () => {
  await updateStudent(INST_A, STU_A2, {
    phone: "9123456789",
    fatherName: "Suresh Babu",
    photoUrl: "https://cdn.example.com/photos/chaithanya-a2.png",
    semester: 4,
    section: "D",
    courseId: COURSE_2,
    academicYearId: AY_2,
  });

  const sessionA2 = {
    userId: "usr-stu-a2",
    email: "chaithanya.s@aarohan.edu.in",
    role: "STUDENT",
    institutionId: INST_A,
    institutionName: "Aarohan PU & Degree College",
    fullName: "Chaithanya R",
    studentId: STU_A2,
  };

  // First load
  const dashRes1 = await getStudentDashboard(
    await makeAuthRequest("http://localhost/api/student/dashboard", sessionA2)
  );
  const dashJson1 = await dashRes1.json();
  assert.equal(dashRes1.status, 200);
  assert.equal(dashRes1.headers.get("cache-control"), "private, no-cache, no-store, must-revalidate");
  assert.equal(dashJson1.data.student.fatherName, "Suresh Babu");
  assert.equal(dashJson1.data.student.phone, "9123456789");
  assert.equal(dashJson1.data.student.photoUrl, "https://cdn.example.com/photos/chaithanya-a2.png");
  assert.equal(dashJson1.data.student.currentSemester, 4);
  assert.equal(dashJson1.data.student.currentSection, "D");

  // Second load ("refresh") and Profile check
  const profRes = await getStudentProfile(
    await makeAuthRequest("http://localhost/api/student/profile", sessionA2)
  );
  const profJson = await profRes.json();
  assert.equal(profRes.status, 200);
  assert.equal(profRes.headers.get("cache-control"), "private, no-cache, no-store, must-revalidate");
  assert.equal(profJson.data.profile.fatherName, "Suresh Babu");
  assert.equal(profJson.data.profile.phone, "9123456789");
  assert.equal(profJson.data.profile.photoUrl, "https://cdn.example.com/photos/chaithanya-a2.png");
  assert.equal(profJson.data.profile.semester, 4);
  assert.equal(profJson.data.profile.section, "D");
  assert.equal(store.students.size, 3); // No duplicate student records created
});

test("Admin creates fee invoice, applies concession, and records payment -> Student Fees API reflects exact math", async () => {
  const newInv = await createFeeInvoice(INST_A, {
    studentId: STU_A2,
    title: "Semester 4 Exam & Library Fee",
    totalAmount: 10000,
    dueDate: new Date("2026-09-01T00:00:00.000Z"),
    items: [
      { description: "Exam Fee", amount: 6000 },
      { description: "Library Fee", amount: 4000 },
    ],
  });
  await applyFeeConcession(INST_A, {
    invoiceId: newInv.id,
    concessionAmount: 1500,
    reason: "Sports quota waiver",
    adminUserId: "usr-admin-a",
  });
  await recordFeePayment(INST_A, {
    invoiceId: newInv.id,
    studentId: STU_A2,
    amount: 3500,
    paymentMethod: "NET_BANKING",
    transactionRef: "NB-TEST-9901",
  });

  const feesRes = await getStudentFees(
    await makeAuthRequest("http://localhost/api/student/fees", {
      userId: "usr-stu-a2",
      email: "chaithanya.s@aarohan.edu.in",
      role: "STUDENT",
      institutionId: INST_A,
      institutionName: "Aarohan PU & Degree College",
      fullName: "Chaithanya R",
      studentId: STU_A2,
    })
  );
  const feesJson = await feesRes.json();
  assert.equal(feesRes.status, 200);
  // Pre-existing inv-a2 (60,000, 15,000 existing concession) + newInv (10,000 - 1,500 concession = 8,500) = 68,500 net total
  assert.equal(feesJson.data.summary.totalFees, 68500);
  assert.equal(feesJson.data.summary.totalConcessions, 16500);
  assert.equal(feesJson.data.summary.totalPaid, 3500);
  assert.equal(feesJson.data.summary.totalOutstanding, 65000);
  assert.equal(feesJson.data.payments.length, 1);
  assert.equal(feesJson.data.payments[0].paymentMethod, "NET_BANKING");
  assert.equal(feesJson.data.payments[0].amount, 3500);
  assert.equal(feesJson.data.payments[0].amountInWords, amountInWordsINR(3500));
});

test("Students are blocked (403) from all Institution Admin student and fee endpoints & cross-tenant update is rejected", async () => {
  const studentSession = {
    userId: "usr-stu-a1",
    email: "chaithanya@aarohan.edu.in",
    role: "STUDENT",
    institutionId: INST_A,
    institutionName: "Aarohan PU & Degree College",
    fullName: "Chaithanya R",
    studentId: STU_A1,
  };

  assert.equal((await getAdminStudents(await makeAuthRequest("http://localhost/api/admin/students", studentSession))).status, 403);
  assert.equal((await postAdminStudent(await makeAuthRequest("http://localhost/api/admin/students", studentSession, "POST", { fullName: "Hack" }))).status, 403);
  assert.equal((await deleteAdminStudent(await makeAuthRequest(`http://localhost/api/admin/students?id=${STU_A1}`, studentSession, "DELETE"))).status, 403);
  assert.equal((await getAdminFees(await makeAuthRequest("http://localhost/api/admin/fees", studentSession))).status, 403);
  assert.equal((await postAdminFee(await makeAuthRequest("http://localhost/api/admin/fees", studentSession, "POST", { studentId: STU_A1 }))).status, 403);
  assert.equal((await getStudentDashboard(await makeAuthRequest(`http://localhost/api/student/dashboard?studentId=${STU_A2}`, studentSession))).status, 403);

  await assert.rejects(
    () => updateStudent(INST_B, STU_A1, { phone: "0000000000" }),
    /Student not found or access denied/
  );
});

test("UI components include synchronized admin fields and clean Student Portal display fallbacks", () => {
  const adminPage = fs.readFileSync(path.join(process.cwd(), "app/admin/students/page.tsx"), "utf8");
  const profilePage = fs.readFileSync(path.join(process.cwd(), "app/student/profile/page.tsx"), "utf8");
  const feesPage = fs.readFileSync(path.join(process.cwd(), "app/student/fees/page.tsx"), "utf8");

  assert.equal(adminPage.includes('label="Father\'s Name"'), true);
  assert.equal(adminPage.includes('label="Profile Photo URL"'), true);
  assert.equal(adminPage.includes('label="Semester"'), true);

  assert.equal(profilePage.includes("Registered Mobile Number"), true);
  assert.equal(profilePage.includes("Father&apos;s Name"), true);
  assert.equal(profilePage.includes("bloodGroup || \"O+\""), false);
  assert.equal(profilePage.includes("formatPortalValue"), true);

  assert.equal(feesPage.includes("Due on Dec 15, 2025"), false);
  assert.equal(feesPage.includes("Download Invoice"), true);
  assert.equal(feesPage.includes("format=pdf"), true);
});

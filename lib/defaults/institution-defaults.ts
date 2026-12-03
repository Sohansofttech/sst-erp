import type {
  InstitutionProfile,
  RoleItem,
  PermissionCategory,
  PeriodConfig,
  AttendanceThresholdConfig,
  GradingScaleConfig,
  CertificateNumberConfig,
} from "@/types/institution";
import { DEFAULT_INSTITUTION_THEME } from "@/lib/theme-utils";

export interface RecentActivity {
  id: string;
  user: string;
  action: string;
  target: string;
  timestamp: string;
  type: "academic" | "security" | "finance" | "student";
}

export const initialInstitutionProfile: InstitutionProfile = {
  id: "inst-sst-01",
  name: "SST Institute of Engineering & Technology",
  code: "SST-BLR-01",
  type: "Engineering & Technology",
  affiliation: "Visvesvaraya Technological University (VTU)",
  accreditation: "NAAC A++ | NBA Accredited",
  establishedYear: 2012,
  email: "admin@sohansoft.in",
  phone: "+91 80 2845 7100",
  alternatePhone: "+91 98801 23456",
  website: "https://sst.edu.in",
  addressLine1: "Tech Campus, Sohan Soft Road, Outer Ring Road",
  addressLine2: "Near Innovation Hub, Whitefield",
  city: "Bengaluru",
  state: "Karnataka",
  postalCode: "560066",
  country: "India",
  logoUrl: "",
  primaryColor: "#123B5A",
  accentColor: "#F5A000",
  academicCalendarType: "Semester",
  currencySymbol: "₹",
  themeConfig: DEFAULT_INSTITUTION_THEME,
};

export const initialPermissionCategories: PermissionCategory[] = [
  {
    id: "cat-academics",
    name: "Academics & Curriculum",
    description: "Management of courses, academic years, classes, streams, sections, and subjects",
    permissions: [
      { id: "academic_years:manage", name: "Manage Academic Years", description: "Create, edit, activate academic calendars and terms", category: "Academics" },
      { id: "courses:manage", name: "Manage Courses & Programs", description: "Create, update degrees, courses, and syllabus configurations", category: "Academics" },
      { id: "departments:manage", name: "Manage Departments", description: "Create departments, assign HODs, view faculty allocation", category: "Academics" },
      { id: "classes:manage", name: "Manage Classes & Sections", description: "Create classes, allocate rooms, assign class teachers", category: "Academics" },
      { id: "subjects:manage", name: "Manage Subjects & Allocations", description: "Configure subjects, credits, and allocate faculty", category: "Academics" },
    ],
  },
  {
    id: "cat-students",
    name: "Student Administration",
    description: "Student lifecycle, admission pipeline, document vault, and guardian links",
    permissions: [
      { id: "students:view", name: "View Student Directory", description: "Search, filter, and inspect student profiles", category: "Students" },
      { id: "students:create", name: "Admit & Enroll Students", description: "Register new admissions, assign roll numbers and sections", category: "Students" },
      { id: "students:edit", name: "Update Student Profiles", description: "Modify student bio, guardian records, and academic history", category: "Students" },
      { id: "students:status", name: "Manage Lifecycle Status", description: "Transfer, suspend, issue TC, or mark alumni status", category: "Students" },
    ],
  },
  {
    id: "cat-staff",
    name: "Staff & Faculty Governance",
    description: "Faculty directory, designation hierarchy, workload, and credential resets",
    permissions: [
      { id: "staff:view", name: "View Staff Records", description: "Access staff directory, qualifications, and department affiliations", category: "Staff" },
      { id: "staff:manage", name: "Manage Staff & Designations", description: "Add new faculty, assign departments, and manage employment status", category: "Staff" },
      { id: "roles:manage", name: "Manage Roles & Permissions", description: "Assign security roles and edit permission grants", category: "Staff" },
    ],
  },
  {
    id: "cat-attendance",
    name: "Attendance & Schedules",
    description: "Daily/period attendance records, biometric sync, and timetable generation",
    permissions: [
      { id: "attendance:view", name: "View Attendance Records", description: "Access attendance registers, percentage reports, and defaulters list", category: "Attendance" },
      { id: "attendance:record", name: "Record & Edit Attendance", description: "Mark student daily or period attendance", category: "Attendance" },
      { id: "timetable:manage", name: "Manage Timetable & Schedules", description: "Define class schedules, substitute teachers, and room allocations", category: "Attendance" },
    ],
  },
  {
    id: "cat-exams",
    name: "Examinations & Grading",
    description: "Exam schedules, hall tickets, marks entry, and report card publishing",
    permissions: [
      { id: "exams:schedule", name: "Schedule Exams & Timetables", description: "Create exam sessions, assign halls, and generate hall tickets", category: "Examinations" },
      { id: "grades:enter", name: "Enter Marks & Assessments", description: "Input internal assessment marks and semester grades", category: "Examinations" },
      { id: "grades:publish", name: "Approve & Publish Results", description: "Finalize grades, generate report cards, and enable verification tokens", category: "Examinations" },
    ],
  },
  {
    id: "cat-finance",
    name: "Fees & Financial Controls",
    description: "Fee structures, concessions, cash counter collection, and daily closure",
    permissions: [
      { id: "fees:structure", name: "Manage Fee Structures", description: "Create fee heads, installment plans, and structure templates", category: "Fees" },
      { id: "fees:collect", name: "Collect Fees & Issue Receipts", description: "Accept cash, card, UPI payments and generate printed receipts", category: "Fees" },
      { id: "fees:concession", name: "Approve Concessions & Waivers", description: "Grant scholarships, management discounts, and sibling benefits", category: "Fees" },
      { id: "cash:close", name: "Perform Cash Counter Closure", description: "Count currency notes, report variance, and submit daily register closure", category: "Fees" },
    ],
  },
  {
    id: "cat-settings",
    name: "Institution Settings & Audit",
    description: "Institutional branding, academic policies, and security audit log access",
    permissions: [
      { id: "settings:manage", name: "Edit Institution Settings", description: "Update name, affiliation, address, branding, and contact details", category: "Settings" },
      { id: "audit:view", name: "View Audit Trail Logs", description: "Review immutable audit trail of administrative modifications", category: "Settings" },
    ],
  },
];

export const initialRoles: RoleItem[] = [
  {
    id: "role-inst-admin",
    name: "Institution Admin",
    code: "ROLE_INST_ADMIN",
    description: "Full administrative jurisdiction over all institution operations, academic configurations, and user governance.",
    isSystemRole: true,
    userCount: 3,
    permissions: [
      "academic_years:manage", "courses:manage", "departments:manage", "classes:manage", "subjects:manage",
      "students:view", "students:create", "students:edit", "students:status",
      "staff:view", "staff:manage", "roles:manage",
      "attendance:view", "attendance:record", "timetable:manage",
      "exams:schedule", "grades:enter", "grades:publish",
      "fees:structure", "fees:collect", "fees:concession", "cash:close",
      "settings:manage", "audit:view",
    ],
  },
  {
    id: "role-academic-coord",
    name: "Academic Coordinator / Dean",
    code: "ROLE_ACADEMIC_COORD",
    description: "Oversees academic calendar, syllabus progression, faculty subject allocations, and timetable compliance.",
    isSystemRole: true,
    userCount: 6,
    permissions: [
      "academic_years:manage", "courses:manage", "departments:manage", "classes:manage", "subjects:manage",
      "students:view", "staff:view", "attendance:view", "timetable:manage",
      "exams:schedule", "grades:enter", "grades:publish", "audit:view",
    ],
  },
  {
    id: "role-hod",
    name: "Head of Department (HOD)",
    code: "ROLE_HOD",
    description: "Departmental lead responsible for departmental course allocation, faculty workload, and internal marks approval.",
    isSystemRole: true,
    userCount: 5,
    permissions: [
      "courses:manage", "classes:manage", "subjects:manage", "students:view",
      "staff:view", "attendance:view", "timetable:manage", "exams:schedule", "grades:enter",
    ],
  },
  {
    id: "role-teacher",
    name: "Faculty / Class Teacher",
    code: "ROLE_FACULTY",
    description: "Classroom instructor scoped to assigned subjects and sections for attendance recording and continuous assessment.",
    isSystemRole: true,
    userCount: 142,
    permissions: ["students:view", "attendance:view", "attendance:record", "grades:enter"],
  },
  {
    id: "role-accountant",
    name: "Senior Accountant / Bursar",
    code: "ROLE_ACCOUNTANT",
    description: "Financial governance, fee category setup, student billing generation, and reconciliation.",
    isSystemRole: true,
    userCount: 4,
    permissions: ["students:view", "fees:structure", "fees:collect", "fees:concession", "cash:close", "audit:view"],
  },
  {
    id: "role-cashier",
    name: "Fee Counter Cashier",
    code: "ROLE_CASHIER",
    description: "Front-desk teller accepting fee receipts, recording cash/UPI, printing vouchers, and submitting daily register totals.",
    isSystemRole: true,
    userCount: 8,
    permissions: ["students:view", "fees:collect", "cash:close"],
  },
  {
    id: "role-exam-officer",
    name: "Controller of Examinations",
    code: "ROLE_EXAM_OFFICER",
    description: "Central exam cell administration, hall ticket dispatch, seating arrangements, and result publishing.",
    isSystemRole: false,
    userCount: 2,
    permissions: ["students:view", "exams:schedule", "grades:enter", "grades:publish"],
  },
];

export const initialPeriodConfigs: PeriodConfig[] = [
  { id: "p-1", periodNumber: 1, label: "Period 1", startTime: "09:00", endTime: "09:50", type: "Teaching", durationMinutes: 50, isBreak: false },
  { id: "p-2", periodNumber: 2, label: "Period 2", startTime: "09:50", endTime: "10:40", type: "Teaching", durationMinutes: 50, isBreak: false },
  { id: "p-break-tea", periodNumber: 0, label: "Morning Tea Break", startTime: "10:40", endTime: "11:00", type: "Break", durationMinutes: 20, isBreak: true },
  { id: "p-3", periodNumber: 3, label: "Period 3", startTime: "11:00", endTime: "11:50", type: "Teaching", durationMinutes: 50, isBreak: false },
  { id: "p-4", periodNumber: 4, label: "Period 4", startTime: "11:50", endTime: "12:40", type: "Teaching", durationMinutes: 50, isBreak: false },
  { id: "p-break-lunch", periodNumber: 0, label: "Lunch Break", startTime: "12:40", endTime: "13:30", type: "Break", durationMinutes: 50, isBreak: true },
  { id: "p-5", periodNumber: 5, label: "Period 5", startTime: "13:30", endTime: "14:20", type: "Teaching", durationMinutes: 50, isBreak: false },
  { id: "p-6", periodNumber: 6, label: "Period 6", startTime: "14:20", endTime: "15:10", type: "Teaching", durationMinutes: 50, isBreak: false },
  { id: "p-7", periodNumber: 7, label: "Period 7", startTime: "15:10", endTime: "16:00", type: "Teaching", durationMinutes: 50, isBreak: false },
];

export const initialAttendanceThreshold: AttendanceThresholdConfig = {
  minimumPercentage: 75,
  warningPercentage: 80,
};

export const initialGradingScaleConfig: GradingScaleConfig = {
  id: "grading-scale-cbcs-10",
  institutionId: "inst-sst-01",
  name: "UGC / AICTE 10-Point Choice Based Credit System (CBCS)",
  academicYearId: "ay-2026-27",
  gradingType: "10-Point Scale",
  iaWeightage: 40,
  semesterExamWeightage: 60,
  minIAPassingPercentage: 40,
  minSemesterExamPassingPercentage: 40,
  minAggregatePassingPercentage: 40,
  sgpaScale: 10.0,
  cgpaFormulaDescription:
    "Cumulative Grade Point Average (CGPA) = Σ(Credits × Grade Point) / Σ(Credits) across all completed semesters.",
  isActive: true,
  updatedAt: "2026-10-01T10:00:00Z",
  grades: [
    { grade: "O", gradePoint: 10, minPercentage: 90, maxPercentage: 100, description: "Outstanding Performance", isPassing: true },
    { grade: "A+", gradePoint: 9, minPercentage: 80, maxPercentage: 89.99, description: "Excellent Performance", isPassing: true },
    { grade: "A", gradePoint: 8, minPercentage: 70, maxPercentage: 79.99, description: "Very Good Performance", isPassing: true },
    { grade: "B+", gradePoint: 7, minPercentage: 60, maxPercentage: 69.99, description: "Good Performance", isPassing: true },
    { grade: "B", gradePoint: 6, minPercentage: 55, maxPercentage: 59.99, description: "Above Average Performance", isPassing: true },
    { grade: "C", gradePoint: 5, minPercentage: 50, maxPercentage: 54.99, description: "Average Performance", isPassing: true },
    { grade: "P", gradePoint: 4, minPercentage: 40, maxPercentage: 49.99, description: "Pass (Threshold Minimum)", isPassing: true },
    { grade: "F", gradePoint: 0, minPercentage: 0, maxPercentage: 39.99, description: "Fail / Backlog (Re-evaluation / Arrear Exam Required)", isPassing: false },
    { grade: "Ab", gradePoint: 0, minPercentage: 0, maxPercentage: 0, description: "Absent from Examination", isPassing: false },
  ],
};

export const initialCertificateNumberConfig: CertificateNumberConfig = {
  prefix: "SST",
  useAcademicYear: false,
  separator: "/",
  sequencePadding: 4,
  typeSequences: {
    BC: 3, SC: 2, TC: 1, CC: 1, CCC: 1, PDC: 1, MC: 1,
    MOI: 1, TR: 1, GC: 1, COND: 1, FC: 1, HC: 1, CUST: 1,
  },
};

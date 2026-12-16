export type FeeImportTargetField =
  | "fullName"
  | "admissionNumber"
  | "rollNumber"
  | "studentUniqueId"
  | "phone"
  | "email"
  | "dateOfBirth"
  | "gender"
  | "academicFee"
  | "paidAmount"
  | "outstandingAmount"
  | "receiptNumber"
  | "paymentMode"
  | "refDate"
  | "referenceNo"
  | "year"
  | "program"
  | "amountInWords"
  | "gatewaySource"
  | "createdBy"
  | "smsSent"
  | "receiptLink2"
  | "gatewayPaymentId"
  | "vendorName"
  | "expenseReferenceNumber"
  | "expenseAmount"
  | "expenseDate";

export interface ColumnMapping {
  [field: string]: string;
}

export interface SheetImportConfig {
  sheetName: string;
  headerRowNumber: number;
  target: "STUDENT_FEE" | "RECEIPT" | "EXPENSE" | "IGNORED";
  mapping: ColumnMapping;
  requiredFields: FeeImportTargetField[];
  matchIdentifiers: Array<"admissionNumber" | "rollNumber" | "studentUniqueId">;
  keyFields: FeeImportTargetField[];
}

export interface RawSheetRow {
  rowNumber: number;
  values: Record<string, string>;
}

export interface ParsedSheet {
  sheetName: string;
  headers: string[];
  rows: RawSheetRow[];
}

export interface MappedFeeRow {
  rowNumber: number;
  fullName: string;
  admissionNumber: string;
  rollNumber: string;
  studentUniqueId: string;
  phone: string;
  email: string;
  dateOfBirth: string;
  gender: string;
  academicFee: number | null;
  paidAmount: number | null;
  outstandingAmount: number | null;
  receiptNumber: string;
  paymentMode: string;
  refDate: string;
  referenceNo: string;
  year?: string;
  program?: string;
  amountInWords?: string;
  gatewaySource?: string;
  createdBy?: string;
  smsSent?: string;
  receiptLink2?: string;
  gatewayPaymentId?: string;
  vendorName: string;
  expenseReferenceNumber: string;
  expenseAmount: number | null;
  expenseDate: string;
}

export interface UnmatchedReceiptRow {
  rowNumber: number;
  sheetName: string;
  studentName: string;
  year: string;
  program: string;
  amount: number | null;
  paymentMode: string;
  refDate: string;
  receiptNumber: string;
  reason: string;
  candidates?: Array<{
    studentId: string;
    rollNumber: string | null;
    admissionNumber: string | null;
    createdAt: string | null;
    status: string;
    className: string | null;
    section: string | null;
    division: string | null;
    academicYear: string | null;
    invoiceCount: number;
    paymentCount: number;
  }>;
}

export interface ReceiptImportSummary {
  totalRows: number;
  validPayments: number;
  voidedSkipped: number;
  blankSkipped: number;
  invalidRows: number;
  matchedStudents: number;
  matchedUniqueStudents: number;
  resolvedByDuplicateRuleCount: number;
  unmatchedCount: number;
  alreadyImportedCount: number;
  duplicateInFileCount: number;
  readyToImportCount: number;
  totalAmount: number;
  readyAmount: number;
  uniqueStudentsInFile: number;
  unmatchedRows: UnmatchedReceiptRow[];
}

export type RowStatus = "VALID" | "DUPLICATE_IN_FILE" | "ERROR";

export interface ValidatedFeeRow {
  rowNumber: number;
  status: RowStatus;
  errors: string[];
  data: MappedFeeRow;
}

export interface ExistingKeyIndex {
  admissionNumbers: Set<string>;
  rollNumbers: Set<string>;
  studentUniqueIds: Set<string>;
  receiptNumbers: Set<string>;
  invoiceNumbers: Set<string>;
  transactionRefs: Set<string>;
}

export type PlanAction = "CREATE" | "SKIP" | "REJECT";

export interface PlannedFeeRow {
  rowNumber: number;
  action: PlanAction;
  reason: string;
  matchedStudentId?: string;
  data: MappedFeeRow;
}

export interface ImportPlan {
  total: number;
  create: number;
  skip: number;
  reject: number;
  rows: PlannedFeeRow[];
  quarantined: PlannedFeeRow[];
}

export interface ApplyResult {
  created: number;
  skipped: number;
  rejected: number;
  studentIds: string[];
  invoiceIds: string[];
  paymentIds: string[];
  receiptIds: string[];
}

export interface QuarantinedRow {
  rowNumber: number;
  sheetName: string;
  reason: string;
  data: Record<string, string>;
}

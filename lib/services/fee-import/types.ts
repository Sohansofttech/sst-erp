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
  vendorName: string;
  expenseReferenceNumber: string;
  expenseAmount: number | null;
  expenseDate: string;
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
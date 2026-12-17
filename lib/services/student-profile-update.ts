const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class StudentProfileUpdateError extends Error {
  constructor(message: string, public readonly statusCode: number = 400) {
    super(message);
    this.name = "StudentProfileUpdateError";
  }
}

export type StudentGenderValue = "MALE" | "FEMALE" | "OTHER";
export type StudentStatusValue =
  | "ACTIVE"
  | "INACTIVE"
  | "SUSPENDED"
  | "ALUMNI"
  | "ARCHIVED"
  | "WITHDRAWN"
  | "TRANSFERRED"
  | "GRADUATED"
  | "ON_LEAVE"
  | "ENQUIRY";

export function normalizeStudentEmail(value: unknown): string {
  if (typeof value !== "string") throw new StudentProfileUpdateError("Student email must be text.");
  const email = value.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) throw new StudentProfileUpdateError("Enter a valid student email address.");
  return email;
}

export function normalizeStudentGender(value: unknown): StudentGenderValue | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string") throw new StudentProfileUpdateError("Select a valid student gender.");
  const normalized = value.trim().toUpperCase();
  if (["MALE", "FEMALE", "OTHER"].includes(normalized)) return normalized as StudentGenderValue;
  throw new StudentProfileUpdateError("Select a valid student gender.");
}

export function normalizeStudentStatus(value: unknown): StudentStatusValue | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new StudentProfileUpdateError("Select a valid student status.");
  const normalized = value.trim().toUpperCase();
  if (
    [
      "ACTIVE",
      "INACTIVE",
      "SUSPENDED",
      "ALUMNI",
      "ARCHIVED",
      "WITHDRAWN",
      "TRANSFERRED",
      "GRADUATED",
      "ON_LEAVE",
      "ENQUIRY",
    ].includes(normalized)
  ) {
    return normalized as StudentStatusValue;
  }
  throw new StudentProfileUpdateError("Select a valid student status.");
}

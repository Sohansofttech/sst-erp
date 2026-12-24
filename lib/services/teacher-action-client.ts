export type TeacherActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string }

/**
 * Unwraps a safe TeacherActionResult returned by a Server Action.
 * Throws inside the browser with the real server validation/auth message so
 * Next.js production builds never mask it as "Minified React error #441".
 */
export function unwrapTeacherAction<T>(result: TeacherActionResult<T>): T {
  if (!result.ok) {
    throw new Error(result.error || "Action failed. Please try again.")
  }
  return result.data
}

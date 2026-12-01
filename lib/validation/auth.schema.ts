import { z } from "zod";

export const LoginSchema = z
  .object({
    email: z.string().trim().max(255).optional(),
    password: z.string().max(255).optional(),
    loginType: z.enum(["PASSWORD", "GOOGLE", "OTP"]).optional().default("PASSWORD"),
    institutionCode: z.string().trim().nullable().optional(),
    portalRole: z.string().trim().nullable().optional(),
    otpProof: z.string().trim().nullable().optional(),
    googleProof: z.string().trim().nullable().optional(),
  })
  .passthrough()
  .superRefine((data, ctx) => {
    if (data.loginType === "GOOGLE") {
      if (!data.googleProof || typeof data.googleProof !== "string" || !data.googleProof.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Verified Google login is required.",
          path: ["googleProof"],
        });
      }
    } else if (data.loginType === "OTP") {
      if (!data.otpProof || typeof data.otpProof !== "string" || !data.otpProof.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Verified OTP login is required.",
          path: ["otpProof"],
        });
      }
    } else {
      if (!data.email || data.email.trim() === "") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Email or identifier is required.",
          path: ["email"],
        });
      }
      if (!data.password || data.password.trim() === "") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Password is required.",
          path: ["password"],
        });
      }
    }
  });

export type LoginInput = z.infer<typeof LoginSchema>;

import { z } from "zod";

export const PaymentOrderSchema = z
  .object({
    invoiceId: z.string().min(1, "Missing invoice ID").trim(),
    studentId: z.string().trim().optional(),
    amount: z
      .union([
        z.number().positive("Amount must be greater than zero"),
        z
          .string()
          .regex(/^\d+(\.\d{1,2})?$/, "Invalid amount format")
          .transform((val) => parseFloat(val)),
      ])
      .optional(),
    currency: z.string().max(10).optional().default("INR"),
    provider: z.enum(["RAZORPAY", "CASHFREE"]).optional(),
    receipt: z.string().optional(),
    notes: z.record(z.string(), z.string()).optional(),
  })
  .passthrough();

export type PaymentOrderInput = z.infer<typeof PaymentOrderSchema>;

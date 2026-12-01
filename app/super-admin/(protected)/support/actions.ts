"use server";

import { revalidatePath } from "next/cache";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { updateTicket } from "../[section]/actions";

export type SupportUpdateState = { message: string; success: boolean; updatedAt?: number };

export async function saveSupportTicket(_state: SupportUpdateState, formData: FormData): Promise<SupportUpdateState> {
  await requireSuperAdmin();
  try {
    await updateTicket(formData);
  } catch (error) {
    console.error("[SuperAdmin:Support] Ticket update failed:", error instanceof Error ? error.name : "Unknown error");
    return { success: false, message: "The ticket could not be updated. Check the selected assignee and try again." };
  }
  revalidatePath(`/super-admin/support/${formData.get("id")}`);
  return { success: true, message: "Ticket updated successfully.", updatedAt: Date.now() };
}

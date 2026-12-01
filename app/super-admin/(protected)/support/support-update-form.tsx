"use client";

import { useActionState, useEffect, useState } from "react";
import { SubmitButton } from "@/components/super-admin/submit-button";
import { saveSupportTicket } from "./actions";

type Props = {
  id: string;
  status: string;
  priority: string;
  assignedToId: string | null;
  assignees: { id: string; name: string; email: string }[];
  currentAssigneeName?: string;
  statuses: { value: string; label: string }[];
  priorities: { value: string; label: string }[];
};

export function SupportUpdateForm({ id, status, priority, assignedToId, assignees, currentAssigneeName, statuses, priorities }: Props) {
  const [state, action] = useActionState(saveSupportTicket, { message: "", success: false });
  const [reply, setReply] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    if (state.success) {
      setReply("");
      setNote("");
    }
  }, [state]);

  const missingAssignee = assignedToId && !assignees.some((assignee) => assignee.id === assignedToId);
  return <form action={action} className="sa-form-grid">
    <input type="hidden" name="id" value={id} />
    <label>Status<select name="status" defaultValue={status}>{statuses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
    <label>Priority<select name="priority" defaultValue={priority}>{priorities.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
    <label>Assigned to<select name="assignedToId" defaultValue={assignedToId ?? ""}>
      <option value="">Unassigned</option>
      {missingAssignee && <option value={assignedToId}>{currentAssigneeName ?? "Current assignee"} (inactive)</option>}
      {assignees.map((assignee) => <option key={assignee.id} value={assignee.id}>{assignee.name} ({assignee.email})</option>)}
    </select></label>
    <label style={{ gridColumn: "1 / -1" }}>Reply to institution<textarea name="reply" rows={3} maxLength={4000} value={reply} onChange={(event) => setReply(event.target.value)} placeholder="Write a reply visible to the institution" /></label>
    <label style={{ gridColumn: "1 / -1" }}>Internal note<textarea name="note" rows={3} maxLength={4000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Visible only to platform staff" /></label>
    {state.message && <p className={`sa-form-message ${state.success ? "sa-form-success" : "sa-form-error"}`} role={state.success ? "status" : "alert"}>{state.message}</p>}
    <SubmitButton className="sa-button sa-button-primary" pendingLabel="Saving...">Save changes</SubmitButton>
  </form>;
}

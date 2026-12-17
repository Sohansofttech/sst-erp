"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Save } from "lucide-react";
import { saveInstitutionBranding, type BrandingFormState } from "@/app/super-admin/(protected)/[section]/actions";

export type BrandingInstitutionOption = {
  id: string;
  name: string;
  displayName: string;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
};

const initialState: BrandingFormState = { success: false, message: "", institutionId: "", values: null };

function SaveButton() {
  const { pending } = useFormStatus();
  return <button className="sa-button sa-button-primary" disabled={pending}><Save size={15} />{pending ? "Saving branding…" : "Save branding"}</button>;
}

export function InstitutionBrandingForm({ institutions }: { institutions: BrandingInstitutionOption[] }) {
  const [state, action] = useActionState(saveInstitutionBranding, initialState);
  const [selectedId, setSelectedId] = useState(institutions[0]?.id ?? "");
  const baseSelected = institutions.find(({ id }) => id === selectedId);
  const selected = baseSelected && state.success && state.institutionId === selectedId && state.values
    ? { ...baseSelected, ...state.values }
    : baseSelected;

  return <form className="sa-card sa-form-card sa-form-grid" action={action}>
    <h3 className="sa-form-title">Institution portal branding</h3>
    <label>Institution<select name="institutionId" required value={selectedId} onChange={(event) => setSelectedId(event.target.value)}><option value="" disabled>Select institution</option>{institutions.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}</select></label>
    <label>Display name<input name="displayName" maxLength={160} defaultValue={selected?.displayName ?? ""} key={`${selectedId}-display`} /></label>
    <label>Logo URL (optional)<input name="logoUrl" type="url" placeholder="https://…" defaultValue={selected?.logoUrl ?? ""} key={`${selectedId}-logo`} /></label>
    <label>Primary colour<input name="primaryColor" type="color" required defaultValue={selected?.primaryColor ?? "#123B5A"} key={`${selectedId}-primary`} /></label>
    <label>Secondary colour<input name="secondaryColor" type="color" required defaultValue={selected?.secondaryColor ?? "#F5A000"} key={`${selectedId}-secondary`} /></label>
    <p className="sa-form-help sa-form-wide">Saved values are persisted to the institution branding and theme settings used by its portal.</p>
    <SaveButton />
    {state.message && <p className={`sa-add-admin-message ${state.success ? "is-success" : "is-error"}`} role={state.success ? "status" : "alert"}>{state.message}</p>}
  </form>;
}

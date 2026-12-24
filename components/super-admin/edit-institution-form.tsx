"use client";

import { useActionState, useState } from "react";
import { InlineBrandSpinner } from "@/components/shared/BrandLoadingScreen";
import { editInstitution, type InstitutionFormState } from "@/app/super-admin/(protected)/institutions/actions";
import {
  DIVISION_TYPE_LABELS,
  getAllowedDivisionTypesForInstitution,
  getDefaultDivisionTypeForInstitution,
  schoolCategories,
  type AuthoritativeDivisionType,
} from "@/lib/institution-type-config";

const initial: InstitutionFormState = { error: null, success: null };
type InstitutionData = { id: string; name: string; code: string | null; slug: string; type: "SCHOOL" | "COLLEGE" | "ACADEMY" | "OTHER"; category: string | null; defaultDivisionType?: AuthoritativeDivisionType | null; email: string | null; phone: string | null; address: string | null; city: string | null; state: string | null; postalCode: string | null; country: string; website: string | null };

export function EditInstitutionForm({ institution }: { institution: InstitutionData }) {
  const [state, action, pending] = useActionState(editInstitution, initial);
  const [type, setType] = useState<InstitutionData["type"]>(institution.type);
  const initialDivisionType =
    institution.defaultDivisionType &&
    getAllowedDivisionTypesForInstitution(institution.type).includes(institution.defaultDivisionType)
      ? institution.defaultDivisionType
      : getDefaultDivisionTypeForInstitution(institution.type, institution.category);
  const [divisionType, setDivisionType] = useState<AuthoritativeDivisionType>(initialDivisionType);
  const allowedDivisions = getAllowedDivisionTypesForInstitution(type);
  const existingSchoolCategory = (schoolCategories as readonly string[]).includes(institution.category ?? "") ? institution.category! : "School";
  return <form className="sa-card sa-institution-edit-form" action={action} onReset={() => { setType(institution.type); setDivisionType(initialDivisionType); }}>
    <input type="hidden" name="id" value={institution.id} />
    <section className="sa-institution-form-section" aria-labelledby="institution-identity-heading">
      <div className="sa-institution-form-section-heading">
        <h4 id="institution-identity-heading">Institution identity</h4>
        <p>Core details used to identify and route this institution.</p>
      </div>
      <div className="sa-form-grid sa-institution-form-grid">
        <label>Name<input name="name" defaultValue={institution.name} required minLength={2} maxLength={160} /></label>
        <label>Code<input name="code" defaultValue={institution.code ?? ""} maxLength={40} /></label>
        <label>Slug<input name="slug" defaultValue={institution.slug} required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={80} /></label>
      </div>
    </section>
    <section className="sa-institution-form-section" aria-labelledby="institution-configuration-heading">
      <div className="sa-institution-form-section-heading">
        <h4 id="institution-configuration-heading">Institution configuration</h4>
        <p>Institution type and its associated category.</p>
      </div>
      <div className="sa-form-grid sa-institution-form-grid">
        <label>Institution type
          <select
            name="type"
            value={type}
            onChange={(event) => {
              const nextType = event.target.value as InstitutionData["type"];
              setType(nextType);
              const nextAllowed = getAllowedDivisionTypesForInstitution(nextType);
              if (!nextAllowed.includes(divisionType)) {
                setDivisionType(getDefaultDivisionTypeForInstitution(nextType));
              }
            }}
          >
            <option value="COLLEGE">College</option>
            <option value="SCHOOL">School / Montessori</option>
            <option value="ACADEMY">Academy</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        <label>Educational division
          <select
            name="divisionType"
            value={divisionType}
            onChange={(event) => setDivisionType(event.target.value as AuthoritativeDivisionType)}
          >
            {allowedDivisions.map((div) => (
              <option key={div} value={div}>
                {DIVISION_TYPE_LABELS[div]}
              </option>
            ))}
          </select>
        </label>
        {type === "SCHOOL"
          ? <label>School category<select name="category" defaultValue={existingSchoolCategory}>{schoolCategories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
          : <label>{type === "ACADEMY" ? "Academy / course category" : type === "COLLEGE" ? "University / affiliation" : "Category"}<input name="category" defaultValue={institution.category ?? ""} maxLength={160} /></label>}
      </div>
    </section>
    <section className="sa-institution-form-section" aria-labelledby="institution-contact-heading">
      <div className="sa-institution-form-section-heading">
        <h4 id="institution-contact-heading">Contact information</h4>
        <p>Primary contact channels for this institution.</p>
      </div>
      <div className="sa-form-grid sa-institution-form-grid">
        <label>Contact email<input name="email" type="email" defaultValue={institution.email ?? ""} /></label>
        <label>Phone<input name="phone" defaultValue={institution.phone ?? ""} maxLength={40} /></label>
        <label>Website<input name="website" type="url" defaultValue={institution.website ?? ""} /></label>
      </div>
    </section>
    <section className="sa-institution-form-section" aria-labelledby="institution-address-heading">
      <div className="sa-institution-form-section-heading">
        <h4 id="institution-address-heading">Address</h4>
        <p>Registered location details.</p>
      </div>
      <div className="sa-form-grid sa-institution-form-grid">
        <label className="sa-institution-address-street">Street address<input name="address" defaultValue={institution.address ?? ""} maxLength={300} /></label>
        <label>City<input name="city" defaultValue={institution.city ?? ""} maxLength={100} /></label>
        <label>State<input name="state" defaultValue={institution.state ?? ""} maxLength={100} /></label>
        <label>Postal code<input name="postalCode" defaultValue={institution.postalCode ?? ""} maxLength={20} /></label>
        <label>Country<input name="country" defaultValue={institution.country} required maxLength={80} /></label>
      </div>
    </section>
    {(state.error || state.success) && (
      <div className="sa-institution-form-feedback">
        {state.error && <p className="sa-form-message sa-form-error" role="alert">{state.error}</p>}
        {state.success && <p className="sa-form-message sa-form-success" role="status">{state.success}</p>}
      </div>
    )}
    <div className="sa-institution-edit-actions">
      <button type="reset" className="sa-button sa-button-secondary" disabled={pending}>Cancel</button>
      <button type="submit" className="sa-button sa-button-primary" disabled={pending}>{pending ? <><InlineBrandSpinner size={14} /> Saving…</> : "Save changes"}</button>
    </div>
  </form>;
}

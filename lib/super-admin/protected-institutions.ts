const protectedApplicationInstitutionIds = new Set([
  "9b16966d-b271-4578-a26b-ecd6a1be51b9",
  "afd8a38e-2aae-416d-986c-b15105179f4b",
  "0772a46b-05dd-4ee7-beaa-f39e423bbf23",
]);

export function isProtectedApplicationInstitutionId(id: string | null | undefined) {
  return id !== null && id !== undefined && protectedApplicationInstitutionIds.has(id);
}

export function assertInstitutionIsNotProtected(id: string) {
  if (isProtectedApplicationInstitutionId(id)) {
    throw new Error("This institution is protected and cannot be submitted for archival or deletion.");
  }
}

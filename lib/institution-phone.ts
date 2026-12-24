const institutionPhonePattern = /^[0-9]{10}$/;

export function isValidInstitutionContactPhone(value: string): boolean {
  return institutionPhonePattern.test(value);
}

export function getInstitutionPhoneInputError(value: string): string {
  if (/[^0-9]/.test(value)) {
    return "Use digits 0–9 only, without spaces, symbols, or a country code.";
  }
  return "Enter exactly 10 digits.";
}

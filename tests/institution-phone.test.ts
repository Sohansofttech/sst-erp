import test from "node:test";
import assert from "node:assert/strict";
import { getInstitutionPhoneInputError, isValidInstitutionContactPhone } from "../lib/institution-phone";

test("institution creation phone accepts exactly ten ASCII digits", () => {
  assert.equal(isValidInstitutionContactPhone("9876543210"), true);
  assert.equal(isValidInstitutionContactPhone("123456789"), false);
  assert.equal(isValidInstitutionContactPhone("12345678901"), false);
  assert.equal(isValidInstitutionContactPhone("98765abc10"), false);
  assert.equal(isValidInstitutionContactPhone("98765-43210"), false);
  assert.equal(isValidInstitutionContactPhone("98765 43210"), false);
  assert.equal(isValidInstitutionContactPhone("+919876543210"), false);
});

test("invalid pasted input gets a clear explanation", () => {
  assert.match(getInstitutionPhoneInputError("98765 43210"), /without spaces/);
  assert.match(getInstitutionPhoneInputError("+919876543210"), /country code/);
  assert.match(getInstitutionPhoneInputError("123456789"), /exactly 10 digits/);
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  applyProfileCorrectionInTransaction,
  buildStudentCurrentValues,
  getLockedOneTimeCorrectionFields,
  parseProfileCorrectionSummary,
  PROFILE_CORRECTION_FIELDS,
  validateAndNormalizeProfileCorrection,
} from "../lib/student/profile-correction";

test("validates all supported correction fields individually and together", () => {
  const fullPayload = {
    proposedBloodGroup: "ab+",
    proposedEmail: "Student.Updated@Example.COM",
    proposedPhone: "+91 9876543211",
    proposedEmergencyPhone: "+91 9876543210",
    proposedAddressLine: "25 Innovation Park, Electronic City",
    proposedCity: "Bengaluru",
    proposedState: "Karnataka",
    proposedPincode: "560100",
    proposedCategory: "OBC",
    proposedDepartment: "Computer Science",
    proposedFatherName: "Ramesh Dega",
    proposedFatherPhone: "9876501234",
    proposedFatherEmail: "father@example.com",
    proposedFatherOccupation: "Engineer",
    proposedFatherAddress: "Father address",
    proposedMotherName: "Lakshmi Dega",
    proposedMotherPhone: "9876505678",
    proposedMotherEmail: "mother@example.com",
    proposedMotherOccupation: "Teacher",
    proposedMotherAddress: "Mother address",
    proposedGuardianName: "Suresh Rao",
    proposedGuardianRelationship: "Uncle",
    proposedGuardianPhone: "9876509999",
    proposedGuardianEmail: "guardian@example.com",
    reason: "Updating family contact details for academic records.",
  };

  const fullResult = validateAndNormalizeProfileCorrection(fullPayload);
  assert.equal(fullResult.ok, true);
  if (fullResult.ok) {
    assert.equal(fullResult.data.proposedValues.proposedBloodGroup, "AB+");
    assert.equal(fullResult.data.proposedValues.proposedEmail, "student.updated@example.com");
    assert.equal(Object.keys(fullResult.data.proposedValues).length, 24);
  }

  for (const field of PROFILE_CORRECTION_FIELDS) {
    const val = (fullPayload as Record<string, string>)[field.key];
    const singleResult = validateAndNormalizeProfileCorrection({
      [field.key]: val,
      reason: `Correcting ${field.label}`,
    });
    assert.equal(singleResult.ok, true, `Expected ${field.key} to validate`);
  }
});

test("supports legacy proposedEmergencyContact compatibility", () => {
  const result = validateAndNormalizeProfileCorrection({
    proposedEmergencyContact: "+91 9988776655",
    proposedAddressLine: "12 MG Road, Bengaluru",
    reason: "Changed residence and emergency phone.",
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.proposedValues.proposedEmergencyPhone, "+91 9988776655");
    assert.equal(result.data.proposedValues.proposedAddressLine, "12 MG Road, Bengaluru");
  }
});

test("rejects empty correction requests, invalid fields, and mass-assignment keys", () => {
  const emptyFields = validateAndNormalizeProfileCorrection({
    reason: "Valid reason without any fields",
  });
  assert.equal(emptyFields.ok, false);

  const missingReason = validateAndNormalizeProfileCorrection({
    proposedEmergencyPhone: "+91 9876543210",
    reason: " ",
  });
  assert.equal(missingReason.ok, false);

  const invalidEmail = validateAndNormalizeProfileCorrection({
    proposedFatherEmail: "not-an-email",
    reason: "Updating father email",
  });
  assert.equal(invalidEmail.ok, false);

  const invalidPhone = validateAndNormalizeProfileCorrection({
    proposedMotherPhone: "123",
    reason: "Updating mother phone",
  });
  assert.equal(invalidPhone.ok, false);

  const invalidBloodGroup = validateAndNormalizeProfileCorrection({
    proposedBloodGroup: "X+",
    reason: "Updating blood group",
  });
  assert.equal(invalidBloodGroup.ok, false);

  const massAssignmentAttempt = validateAndNormalizeProfileCorrection({
    proposedBloodGroup: "O+",
    rollNumber: "HACKED001",
    studentUniqueId: "HACKED-ID",
    reason: "Attempted mass assignment",
  });
  assert.equal(massAssignmentAttempt.ok, false);
});

test("builds current values snapshot and parses summary for comparison", () => {
  const current = buildStudentCurrentValues({
    bloodGroup: "O+",
    institutionalEmail: "parthiv@sst.edu",
    emergencyPhone: "+91 9000000001",
    addressLine: "Old Address",
    city: "Bengaluru",
    state: "Karnataka",
    postalCode: "560100",
    category: "General",
    currentDepartment: { name: "Computer Science" },
    guardianLinks: [
      {
        relationship: "FATHER",
        guardianAccount: {
          fullName: "Old Father",
          phone: "9111111111",
          occupation: "Engineer",
          address: "Old father address",
          user: { email: "oldfather@sst.edu" },
        },
      },
    ],
  });

  const summary = parseProfileCorrectionSummary(
    JSON.stringify({
      proposedBloodGroup: "A+",
      proposedFatherName: "New Father",
      reason: "Correction needed",
      currentValues: current,
    }),
  );

  assert.equal(summary.reason, "Correction needed");
  assert.equal(summary.changes.length, 2);
  assert.deepEqual(summary.changes[0], {
    key: "proposedBloodGroup",
    label: "Blood Group",
    section: "PERSONAL",
    currentValue: "O+",
    requestedValue: "A+",
  });
  assert.deepEqual(summary.changes[1], {
    key: "proposedFatherName",
    label: "Father's Name",
    section: "FATHER",
    currentValue: "Old Father",
    requestedValue: "New Father",
  });
});

test("applies student and guardian updates atomically in transaction and updates existing father/mother/guardian", async () => {
  const calls: Array<{ op: string; args: any }> = [];

  const mockTx: any = {
    student: {
      findFirst: async () => ({
        id: "stu-1",
        institutionId: "inst-1",
        userId: "user-1",
      }),
      update: async (args: any) => {
        calls.push({ op: "student.update", args });
        return { id: "stu-1" };
      },
    },
    user: {
      findUnique: async ({ where }: any) => {
        if (where.email === "newstudent@sst.edu") return null;
        return null;
      },
      update: async (args: any) => {
        calls.push({ op: "user.update", args });
        return { id: args.where.id };
      },
      create: async (args: any) => {
        calls.push({ op: "user.create", args });
        return { id: "new-guardian-user", ...args.data, guardianAccount: null };
      },
    },
    guardianLink: {
      findMany: async () => [
        {
          id: "gl-father",
          relationship: "FATHER",
          guardianAccount: {
            id: "ga-father",
            userId: "u-father",
            fullName: "Old Father",
            phone: "9000000000",
            relationship: "FATHER",
            user: { email: "oldfather@sst.edu" },
          },
        },
      ],
      update: async (args: any) => {
        calls.push({ op: "guardianLink.update", args });
      },
      upsert: async (args: any) => {
        calls.push({ op: "guardianLink.upsert", args });
      },
    },
    guardianAccount: {
      findFirst: async () => null,
      update: async (args: any) => {
        calls.push({ op: "guardianAccount.update", args });
      },
      create: async (args: any) => {
        calls.push({ op: "guardianAccount.create", args });
        return { id: "ga-new", ...args.data };
      },
    },
    department: {
      findMany: async () => [{ id: "dept-computer-science" }],
    },
  };

  const result = await applyProfileCorrectionInTransaction(mockTx, {
    institutionId: "inst-1",
    requestUserId: "user-1",
    requestedDataJson: JSON.stringify({
      proposedBloodGroup: "B+",
      proposedEmail: "newstudent@sst.edu",
      proposedEmergencyPhone: "+91 9888888888",
      proposedAddressLine: "New Address Line",
      proposedCity: "Mysuru",
      proposedState: "Karnataka",
      proposedPincode: "570001",
      proposedCategory: "OBC",
      proposedDepartment: "Computer Science",
      proposedFatherName: "Updated Father",
      proposedFatherOccupation: "Doctor",
      proposedFatherAddress: "New father address",
      proposedMotherName: "New Mother",
      proposedMotherPhone: "+91 9777777777",
      proposedMotherOccupation: "Teacher",
      proposedMotherAddress: "New mother address",
      proposedGuardianName: "Local Guardian",
      proposedGuardianRelationship: "Uncle",
    }),
  });

  assert.equal(result.studentId, "stu-1");
  const studentUpdateCall = calls.find((c) => c.op === "student.update");
  assert.ok(studentUpdateCall);
  assert.equal(studentUpdateCall.args.data.bloodGroup, "B+");
  assert.equal(studentUpdateCall.args.data.emergencyPhone, "+91 9888888888");
  assert.equal(studentUpdateCall.args.data.emergencyContact, "+91 9888888888");
  assert.equal(studentUpdateCall.args.data.addressLine, "New Address Line");
  assert.equal(studentUpdateCall.args.data.city, "Mysuru");
  assert.equal(studentUpdateCall.args.data.state, "Karnataka");
  assert.equal(studentUpdateCall.args.data.pincode, "570001");
  assert.equal(studentUpdateCall.args.data.postalCode, "570001");
  assert.equal(studentUpdateCall.args.data.category, "OBC");
  assert.equal(
    studentUpdateCall.args.data.currentDepartment.connect.id_institutionId.id,
    "dept-computer-science",
  );
  assert.equal(studentUpdateCall.args.data.email, "newstudent@sst.edu");

  const fatherAccountUpdate = calls.find((c) => c.op === "guardianAccount.update");
  assert.ok(fatherAccountUpdate);
  assert.equal(fatherAccountUpdate.args.data.fullName, "Updated Father");
  assert.equal(fatherAccountUpdate.args.data.occupation, "Doctor");
  assert.equal(fatherAccountUpdate.args.data.address, "New father address");

  const createdAccounts = calls.filter((c) => c.op === "guardianAccount.create");
  assert.equal(createdAccounts.length, 2); // Mother + Guardian created & linked
  const motherAccountCreate = createdAccounts.find((c) => c.args.data.relationship === "MOTHER");
  assert.ok(motherAccountCreate);
  assert.equal(motherAccountCreate.args.data.occupation, "Teacher");
  assert.equal(motherAccountCreate.args.data.address, "New mother address");
});

test("rejects cross-institution email conflict inside transaction so transaction rolls back", async () => {
  const mockTx: any = {
    student: {
      findFirst: async () => ({
        id: "stu-1",
        institutionId: "inst-1",
        userId: "user-1",
      }),
      update: async () => ({}),
    },
    user: {
      findUnique: async () => ({
        id: "other-user",
        institutionId: "inst-other",
      }),
    },
  };

  await assert.rejects(
    () =>
      applyProfileCorrectionInTransaction(mockTx, {
        institutionId: "inst-1",
        requestUserId: "user-1",
        requestedDataJson: JSON.stringify({
          proposedEmail: "taken@other-inst.edu",
        }),
      }),
    /already in use/i,
  );
});

test("enforces student-only route guard, session-derived identity, and sanitized history", () => {
  const routePath = path.join(
    process.cwd(),
    "app/api/student/profile/requests/route.ts",
  );
  const routeSrc = fs.readFileSync(routePath, "utf8");

  assert.match(routeSrc, /requireRole\(req,\s*\["STUDENT"\]\)/);
  assert.match(routeSrc, /assertStudentPasswordChanged\(session\)/);
  assert.match(routeSrc, /userId:\s*session\.userId/);
  assert.match(routeSrc, /institutionId:\s*session\.institutionId/);
  assert.match(routeSrc, /Cannot specify studentId or institutionId/);
  assert.doesNotMatch(routeSrc, /reviewedByUserId/);
});

test("admin approval workflow uses atomic transaction and does not mutate student on rejection", () => {
  const servicePath = path.join(
    process.cwd(),
    "lib/services/institution-admin.service.ts",
  );
  const serviceSrc = fs.readFileSync(servicePath, "utf8");

  assert.match(serviceSrc, /db\.\$transaction\(async \(tx\)/);
  assert.match(serviceSrc, /status === "APPROVED" && reqRow\.requestType === "PROFILE_CORRECTION"/);
  assert.match(serviceSrc, /applyProfileCorrectionInTransaction\(tx,/);
  assert.match(serviceSrc, /existingReq\.status !== "PENDING"/);
});

test("primary phone and emergency phone corrections update distinct fields without overwriting each other", async () => {
  const makeMockTx = () => {
    const ops: Array<{ op: string; data: any }> = [];
    const tx: any = {
      student: {
        findFirst: async () => ({ id: "stu-1", institutionId: "inst-1", userId: "user-1" }),
        update: async ({ data }: any) => {
          ops.push({ op: "student.update", data });
          return { id: "stu-1", ...data };
        },
      },
      user: {
        update: async ({ data }: any) => {
          ops.push({ op: "user.update", data });
          return { id: "user-1", ...data };
        },
      },
    };
    return { tx, ops };
  };

  // Primary phone only
  const primary = makeMockTx();
  await applyProfileCorrectionInTransaction(primary.tx, {
    institutionId: "inst-1",
    requestUserId: "user-1",
    requestedDataJson: JSON.stringify({ proposedPhone: "+91 7842259582" }),
  });
  const primaryStu = primary.ops.find((o) => o.op === "student.update")?.data;
  const primaryUsr = primary.ops.find((o) => o.op === "user.update")?.data;
  assert.equal(primaryStu.phone, "+91 7842259582");
  assert.equal(primaryStu.emergencyPhone, undefined);
  assert.equal(primaryStu.emergencyContact, undefined);
  assert.equal(primaryUsr.phone, "+91 7842259582");

  // Emergency phone only
  const emergency = makeMockTx();
  await applyProfileCorrectionInTransaction(emergency.tx, {
    institutionId: "inst-1",
    requestUserId: "user-1",
    requestedDataJson: JSON.stringify({ proposedEmergencyPhone: "+91 9000000009" }),
  });
  const emergStu = emergency.ops.find((o) => o.op === "student.update")?.data;
  assert.equal(emergStu.emergencyPhone, "+91 9000000009");
  assert.equal(emergStu.emergencyContact, "+91 9000000009");
  assert.equal(emergStu.phone, undefined);
  assert.equal(emergency.ops.find((o) => o.op === "user.update"), undefined);
});

test("Modal keeps cursor focus stable across parent rerenders and restores focus on close", () => {
  const modalPath = path.join(process.cwd(), "components/shared/Modal.tsx");
  const modalSrc = fs.readFileSync(modalPath, "utf8");

  assert.match(modalSrc, /onCloseRef = useRef\(onClose\)/);
  assert.match(modalSrc, /\}, \[isOpen\]\);/);
  assert.match(modalSrc, /!modalRef\.current\.contains\(document\.activeElement\)/);
  assert.match(modalSrc, /previousFocusRef\.current\.focus\(\)/);
});

test("locks student and parent (father/mother) phone and email independently after one APPROVED correction, leaving guardian unlocked", () => {
  const noneApproved = getLockedOneTimeCorrectionFields([
    {
      status: "PENDING",
      requestedDataJson: JSON.stringify({
        proposedPhone: "+91 9876543210",
        proposedEmail: "pending@example.com",
        proposedFatherPhone: "+91 9876543212",
        proposedMotherEmail: "pending.mom@example.com",
      }),
    },
    {
      status: "REJECTED",
      requestedDataJson: JSON.stringify({
        proposedPhone: "+91 9876543211",
        proposedEmail: "rejected@example.com",
        proposedFatherEmail: "rejected.dad@example.com",
        proposedMotherPhone: "+91 9876543213",
      }),
    },
  ]);
  assert.deepEqual(noneApproved, {
    proposedPhone: false,
    proposedEmail: false,
    proposedFatherPhone: false,
    proposedFatherEmail: false,
    proposedMotherPhone: false,
    proposedMotherEmail: false,
  });

  const partialApproved = getLockedOneTimeCorrectionFields([
    {
      status: "APPROVED",
      requestedDataJson: JSON.stringify({
        proposedPhone: "+91 7842259582",
        proposedFatherPhone: "+91 9000011111",
        proposedMotherEmail: "mom@example.com",
        proposedGuardianPhone: "+91 9000022222",
        proposedGuardianEmail: "guardian@example.com",
      }),
    },
  ]);
  assert.deepEqual(partialApproved, {
    proposedPhone: true,
    proposedEmail: false,
    proposedFatherPhone: true,
    proposedFatherEmail: false,
    proposedMotherPhone: false,
    proposedMotherEmail: true,
  });
  assert.equal((partialApproved as Record<string, boolean>).proposedGuardianPhone, undefined);
  assert.equal((partialApproved as Record<string, boolean>).proposedGuardianEmail, undefined);
});

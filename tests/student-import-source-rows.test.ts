import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { applyColumnMapping, parseImportFileBuffer } from "../lib/services/student-import.service";

for (const format of ["xlsx", "xls"] as const) {
  test(`${format} student import retains physical row numbers across blank rows and merges`, async () => {
    const workbook = XLSX.utils.book_new();
    const first = XLSX.utils.aoa_to_sheet([
      [],
      [],
      [null, "Student Name", "Admission Number", "Class"],
      [null, "First Student", "A1", "Class A"],
      [],
      [null, "Second Student", "A2"],
    ]);
    first["!merges"] = [XLSX.utils.decode_range("D4:D6")];
    XLSX.utils.book_append_sheet(workbook, first, "Roster A");
    const second = XLSX.utils.aoa_to_sheet([
      ["Full Name", "Admission No", "Mobile Number", "Registered Date of Birth", "Stream"],
      [],
      ["Third Student", "A3", "9876543210", "2008-05-06", "Science"],
    ]);
    XLSX.utils.book_append_sheet(workbook, second, "Roster B");
    const buffer = Buffer.from(XLSX.write(workbook, {
      bookType: format === "xls" ? "biff8" : "xlsx",
      type: "buffer",
    }));

    const parsed = await parseImportFileBuffer(`students.${format}`, "", buffer);
    const rows = applyColumnMapping(parsed.rows, parsed.suggestedMapping);
    assert.deepEqual(rows.map(({ fullName, admissionNumber, sourceSheet, sourceRow, className }) => ({
      fullName, admissionNumber, sourceSheet, sourceRow, className,
    })), [
      { fullName: "First Student", admissionNumber: "A1", sourceSheet: "Roster A", sourceRow: 4, className: "Class A" },
      { fullName: "Second Student", admissionNumber: "A2", sourceSheet: "Roster A", sourceRow: 6, className: "Class A" },
      { fullName: "Third Student", admissionNumber: "A3", sourceSheet: "Roster B", sourceRow: 3, className: undefined },
    ]);
    assert.equal(rows[2].phone, "9876543210");
    assert.equal(rows[2].dateOfBirth, "2008-05-06");
    assert.equal(rows[2].courseCode, "Science");
  });
}

test("header detection ignores leading blank rows while retaining physical row numbers", async () => {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ...Array.from({ length: 60 }, () => []),
    ["Name", "Admission Number"],
    ["Student", "A1"],
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, "Intake");
  const buffer = Buffer.from(XLSX.write(workbook, { bookType: "xlsx", type: "buffer" }));

  const parsed = await parseImportFileBuffer("students.xlsx", "", buffer);
  const rows = applyColumnMapping(parsed.rows, parsed.suggestedMapping);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sourceRow, 62);
  assert.equal(rows[0].admissionNumber, "A1");
});

test("does not infer a class or identities from a worksheet name and fixed columns", async () => {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ["No", "Name", "", "No", "Name", "", "No", "Name"],
    [1, "First", "", 2, "Second", "", 3, "Third"],
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, "Sheet12");
  const buffer = Buffer.from(XLSX.write(workbook, { bookType: "xlsx", type: "buffer" }));

  const parsed = await parseImportFileBuffer("students.xlsx", "", buffer);
  assert.equal(parsed.rows.length, 0);
  assert.equal(parsed.worksheetSummaries[0].purpose, "OTHER");
});

test("does not invent missing admission or roll numbers", () => {
  const [row] = applyColumnMapping(
    [{ "Student Name": "Student", "SATS Number": "S1" }],
    { fullName: "Student Name", satsNumber: "SATS Number" },
  );
  assert.equal(row.rollNumber, "");
  assert.equal(row.admissionNumber, "");
  assert.equal(row.satsNumber, "S1");
});

test("parses a 10,000-student workbook without losing source rows", async () => {
  const workbook = XLSX.utils.book_new();
  const data = [
    ["Name", "Admission Number"],
    ...Array.from({ length: 10_000 }, (_, i) => [`Student ${i}`, `A${i}`]),
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(data), "Intake");
  const buffer = Buffer.from(XLSX.write(workbook, { bookType: "xlsx", type: "buffer" }));

  const parsed = await parseImportFileBuffer("students.xlsx", "", buffer);
  assert.equal(parsed.rows.length, 10_000);
  assert.equal(parsed.rows[9_999].__sourceRow, "10001");
});

test("rejects oversized worksheet ranges before expanding blank rows", async () => {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([["Name", "Admission Number"]]);
  sheet["!ref"] = "A1:B1000001";
  XLSX.utils.book_append_sheet(workbook, sheet, "Intake");
  const buffer = Buffer.from(XLSX.write(workbook, { bookType: "xlsx", type: "buffer" }));

  await assert.rejects(
    parseImportFileBuffer("students.xlsx", "", buffer),
    /exceeds the supported range of [\d,]+ cells/,
  );
});

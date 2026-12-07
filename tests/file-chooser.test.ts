import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const page = readFileSync(
  new URL("../app/admin/students/import/page.tsx", import.meta.url),
  "utf8"
);

test("file chooser exposes a visible, labelled Choose File action", () => {
  assert.match(page, />\s*Choose File\s*</, "visible Choose File button label");
  assert.match(page, /type="file"/, "native file input present");
  assert.match(page, /accept="\.csv,\.xlsx"/, "supported formats declared on input");
  assert.match(page, /aria-label="Choose a CSV or XLSX student roster file"/, "screen-reader label");
});

test("selected file can be replaced or removed", () => {
  assert.match(page, />\s*Replace\s*</, "replace control");
  assert.match(page, />\s*Remove\s*</, "remove control");
  assert.match(page, /setUploadedFile\(null\)/, "remove clears selected file");
});

test("supported formats and size limit are communicated", () => {
  assert.match(page, /Supported formats:/, "formats hint");
  assert.match(page, /MAX_IMPORT_FILE_BYTES \/ \(1024 \* 1024\)/, "size limit hint");
});

test("drag-and-drop and validation behaviour are preserved", () => {
  assert.match(page, /onDrop=\{/, "drop handler preserved");
  assert.match(page, /onDragOver=\{/, "drag-over handler preserved");
  assert.match(page, /Unsupported file format\. Please choose a \.csv or \.xlsx student file\./, "format validation preserved");
  assert.match(page, /File exceeds the \$\{MAX_IMPORT_FILE_BYTES/, "size validation preserved");
});
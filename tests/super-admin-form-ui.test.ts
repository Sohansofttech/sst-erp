import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = process.cwd();
const css = readFileSync(`${root}/app/super-admin/super-admin.css`, "utf8");
const createForm = readFileSync(`${root}/components/super-admin/create-institution-form.tsx`, "utf8");

test("institution creation uses an accessible strict numeric 10-digit phone field", () => {
  assert.match(createForm, /name="phone"[\s\S]*?type="tel"[\s\S]*?inputMode="numeric"/);
  assert.match(createForm, /maxLength=\{10\}/);
  assert.match(createForm, /pattern="\[0-9\]\{10\}"/);
  assert.match(createForm, /onPaste=\{/);
  assert.match(createForm, /aria-invalid=\{phoneError !== null\}/);
});

test("announcement controls use SST ERP field borders and restrained focus styling", () => {
  assert.match(css, /\.sa-announcement-form input:not\(\[type="checkbox"\]\), \.sa-announcement-form select, \.sa-announcement-form textarea \{ border:1px solid #cbd5e1; border-radius:7px; background:#fff/);
  assert.match(css, /\.sa-announcement-form button:focus-visible \{ border-color:var\(--sa-blue\); outline:2px solid/);
});

test("domain management shortcut aligns to the content width and stacks on mobile", () => {
  assert.match(css, /\.sa-domain-shortcut \{ box-sizing:border-box; display:flex; width:100%; min-width:0/);
  assert.match(css, /@media \(max-width: 640px\) \{[\s\S]*?\.sa-domain-shortcut \{ align-items:flex-start; flex-direction:column/);
});

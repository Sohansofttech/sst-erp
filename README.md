This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Importing students from a PDF

On the institution admin Students page, select **Import Students**, upload a text-based
spreadsheet-style roster PDF, and review the extracted rows. This importer supports
the tiled roster format with Student Name (or Column 1), Academic Fee, Fee Paid and
Balance headings and adjacent student-detail pages. Other layouts and scanned PDFs
are not supported. The PDF must be at most 10 MB and 200 pages.

Review the destination and preview, then use **Submit for approval** in the dialog footer.
On the institution admin Approvals page, approve the submitted rows to create student
profiles; they do not appear in the Student Directory before approval.
Missing roll and admission
numbers receive deterministic `PDF-TEMP-` identifiers. Conflicting identifiers and
repeated or already-existing names require identity review; exact identifier matches
are skipped. Birth dates with ambiguous day/month order are not saved. A course is
assigned only when its name or code uniquely matches an existing institution course.
The existing approval process controls account and enrollment creation.
Birth date and gender must be nullable in the database, as in the Prisma Student model;
apply the `20261202_student_optional_demographics` migration before importing to older databases.
The student import jobs and approval/outbox migrations must also be present. Review
migration history and take a backup before applying any pending migrations.

Download the student and payment reports to retain source fields that cannot safely
be stored, including unmatched courses, father names without verified guardian
contacts, and clipped photo links. The active academic year in the PDF is
document-level and is not assigned to students. Fee summaries and payment histories
are displayed separately but not imported: the export lacks invoice due dates and
backend payment verification. Submission is atomic; if the response is interrupted,
review and re-upload the PDF. Existing and staged identifiers are checked again.

For spreadsheet imports, preview row numbers refer to the original worksheet rows,
including when blank rows or merged cells are present. Each worksheet's used range,
measured from cell A1, is limited to 2,000,000 cells. Spreadsheet student imports do
not currently submit fee data for approval or automatically create fee assignments;
rows containing fee values are blocked with reconciliation diagnostics. Missing
spreadsheet admission and roll numbers must be supplied rather than invented.
Rows containing a class or a separate SATS number also require manual review; the
spreadsheet approval workflow does not yet save those fields.
Spreadsheet validation flags matching normalized student names and phone numbers
within the institution as possible duplicates. Approval rechecks this evidence
under a transaction-scoped lock; it does not automatically merge records.
The legacy fee-import apply service is disabled because it fabricated historical
payment/receipt records and defaulted missing dates. The draft opening-balance schema
is not an enabled import workflow; it requires review and an approved migration.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

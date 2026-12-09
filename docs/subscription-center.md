# Subscription Center

The global Subscription Center is available to authorized Super Admins at
`/subscriptions`. Institution Admin views remain institution-scoped; plan and
subscription management actions independently require Super Admin authorization.
Institution Admin plan purchases and renewals are available from the central
portal's plans page and use the existing server-side checkout and verification
routes. The legacy `/subscription` and `/admin/subscriptions` pages use a
short-lived, single-use billing handoff to reach the canonical `/subscriptions`
URL without forwarding an institution ID or the source session cookie. The
handoff landing page is `/billing-handoff`, outside the protected subscription
layout. It requires an explicit confirmation, then revalidates the live user,
password signature, institution state, and administrator membership before
setting a host-only central-domain session cookie. Handoff and checkout
idempotency require the additive migration below; the migration has not been
applied.
The handoff token is carried in the URL fragment and removed before validation.
If it expires or has already been used, return to the institution portal to
request a new handoff; the link on the error page does not reuse the token.
Institution totals count platform institutions that are not archived, including
pending and suspended institutions. The register offers separate views for
archived platform institutions and ERP-only institutions with no matching
platform institution ID; neither is included in the total. ERP-only institutions
are marked **Not linked** and cannot receive a subscription until reconciled;
subscription foreign keys refer to the platform institution table, and some ERP
IDs are not UUIDs. Do not automatically create or match these records without
reviewing their identities.

Set `SUBSCRIPTION_PORTAL_URL` to the central origin when it differs from the ERP
origin (for example `http://localhost:3000` when the ERP runs on port 3001).
In production it must use HTTPS on the canonical host. Both applications must
share the billing database and compatible session-signing configuration.

## Razorpay configuration

The existing server-only `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and
`RAZORPAY_WEBHOOK_SECRET` configure the shared merchant and webhook. Subscription
checkout defaults to test mode; `RAZORPAY_SUBSCRIPTION_MODE` must be `test` or
`live`. Live checkout additionally requires production `NODE_ENV` and
`RAZORPAY_SUBSCRIPTION_LIVE_ENABLED=true`. The key ID must match the selected
mode and a webhook secret must be present. If `APP_ENV` or `VERCEL_ENV` is set,
it must also be `production` for live checkout. Razorpay itself authenticates the
opaque key pair, and a valid signed event verifies the webhook secret; neither
can be proven from configuration alone. Never switch modes while pending
orders require reconciliation: checkout records are tagged with their provider
mode and cannot be reused or settled using another mode's credentials.

Plans use the existing platform feature catalogue and subscription tables.
Student capacity is controlled by the plan's student limit. The old user-limit
column is retained for existing data but is not shown or changed by plan management.
Plans with existing subscriptions cannot have their price, billing period, or
limits changed; create a new plan instead. Plans serving active or trial
subscriptions cannot be disabled because doing so would remove feature access.

Free plan assignments activate immediately and, after confirmation, replace the
current subscription. Paid assignments are recorded as pending; the institution
must complete the existing checkout before access is activated. Paid purchases
are scheduled after existing active or scheduled subscription periods. Paid
renewals also use checkout. A validity extension is a
complimentary administrative action and does not create a payment or invoice.
Actions and plan changes are audited; subscription history includes the recorded
events, invoices, and payment references. A payment reference is not a
downloadable receipt document.

## Checkout idempotency and order reconciliation

The invoice, payment, and durable checkout request are saved before requesting
a Razorpay order. Requests are scoped to the institution and carry a hashed
idempotency key and request fingerprint; a database uniqueness constraint also
allows only one active checkout for a plan/renewal intent. A received order ID
is conditionally saved with up to three local attempts. The provider order
request is never retried automatically.

If the provider response or local persistence is uncertain, the request remains
recoverable and checkout is not opened. A retry with the same request or intent
reconciles by the invoice-number receipt and verifies the order's notes, amount,
currency, and status before attaching it. Signed payment verification and
webhooks can also recover an order ID only after matching the checkout request,
tenant, invoice, and amount. Ambiguous or absent provider results remain
`OUTCOME_UNKNOWN`; do not create a replacement order, mark an invoice paid, or
activate a subscription manually. Use controlled provider-side reconciliation.
Successful settlement updates the payment, invoice, subscription, and checkout
request in one database transaction.

Operators can search payment records by invoice, order ID, or payment reference
in Super Admin billing; Subscription Center payment search also includes order
and payment IDs. Check application logs for the invoice and, if received,
the order ID. Compare the invoice, institution, amount, currency and provider
records before any manual reconciliation. A timeout or invalid provider
response does not establish whether an order exists. A process crash before
logging the response can also leave the ID unavailable locally. Do not mark an
invoice paid or activate a subscription merely from an order ID: captured
payment verification and normal settlement remain necessary. The current schema
keeps Razorpay order IDs on the existing `Payment` records; the checkout request
table does not duplicate that provider identifier. Student-fee payments continue
to use their separate fee-payment records and webhook settlement path.

## Database prerequisites

The existing migrations `7_subscription_razorpay_billing` and
`8_student_capacity_limit` add the payment order and invoice description fields
required by checkout and printable invoice views, and the plan student limit field respectively. If they
have not been applied, plan student limits are shown as unavailable, and
checkout cannot function correctly. No database changes are made by opening
the Subscription Center.

The additive migration
`20261207_subscription_billing_handoff_checkout_idempotency` is a proposal only.
It adds the handoff and checkout-request tables, a tenant-safe composite invoice
key, and indexes/constraints; it does not update or delete existing invoice,
payment, or student-fee rows. It must not be applied until the corrected schema
and SQL have been reviewed and explicitly approved.

After separate approval, review migration history and back up the target
database before deploying:

```powershell
npx prisma migrate status
npx prisma migrate deploy
```

`migrate deploy` applies **all** pending migrations, not only the two listed
above. Review any other pending migrations and any differences between the
database migration history and this repository before running it. Do not use
`prisma db push` against an existing shared database to work around migration
history issues. No migration or database deployment has been run for this
handoff/idempotency work.

Revenue includes only payments with status `SUCCEEDED`, grouped by currency.
The pending subscription count represents records in `PAST_DUE`; the schema
does not define a separate pending subscription status. Renewal notifications
and standalone downloadable receipt files are not implemented by these pages.

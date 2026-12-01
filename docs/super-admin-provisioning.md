# Super Admin Setup and Provisioning

## Required Configuration

Keep the existing values in the local, ignored `.env` file private.

The portal uses:

- `DATABASE_URL` for PostgreSQL/Prisma.
- `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for the shared Supabase Auth project.
- `NEXT_PUBLIC_SITE_URL` as the public base URL for Supabase password recovery redirects (`http://localhost:3000` in local development).

Configure `/admin/auth/callback` as an allowed redirect URL in Supabase Auth. Configure Supabase password sign-in and email delivery before expecting reset emails. SMTP/email delivery has not been verified by this code change.

Institution administrator invitations also require a public HTTPS application URL in production (`NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SITE_URL`, or `APP_BASE_URL`, in that order). Configure either `RESEND_API_KEY` with a verified sender in `EMAIL_FROM` or `INSTITUTION_INVITATION_FROM_EMAIL`, or the SMTP host and credentials. Provider acceptance does not guarantee inbox delivery. If invitation delivery fails after creation, use the existing institution's administrator provisioning action to retry rather than creating the institution again.

## Provision the First Super Admin

1. A trusted project administrator creates or invites the person's account in the existing Supabase Auth project and verifies the email address.
2. Obtain that Auth user's UUID from the trusted Supabase dashboard.
3. After the shared initial database migration is reviewed and applied, a trusted database administrator creates the matching `User` profile with the same UUID, the verified email/name, `status = ACTIVE`, and `platformRole = SUPER_ADMIN`.
4. The person signs in at `/super-admin/login` with the password set through Supabase. The server checks the Supabase session and matching active Prisma role before opening `/super-admin`.

Do not place passwords, Supabase service-role keys or database credentials in source code, browser storage, or this document.

Do not grant the role to an account based only on an email submitted in the UI.

There is no service-role key or agreed user-invitation endpoint configured here, so this portal does not create Auth users or grant roles itself.

## Database Migration Coordination

The feature branch contains an additive migration for the Super Admin data models. The repository's earlier migration status showed `0_init` as pending.

Review the shared baseline and this additive migration with the team before applying anything to the shared database. Do not run migrations against production from this portal setup process.

Existing portals must coordinate on the shared model names and feature entitlement helper before integration.

## Local Development and Authentication

Run `npm run dev` and visit `http://localhost:3000/super-admin/login`.

`/super-admin` requires a real Supabase-authenticated user whose database profile is active and assigned `SUPER_ADMIN`.

Super Admin authentication is always required, including during local development.
-- DRAFT ONLY: owner review required before applying to Supabase.
-- The inspected 38 tables had RLS disabled, no policies, and broad grants to
-- both anon and authenticated. Application source uses Prisma for table access;
-- Supabase clients in this repository are used for Auth and Storage.
-- The inspected grants also include TRUNCATE on every public table; RLS does
-- not constrain TRUNCATE, so this draft revokes it across the whole schema.
-- Enabling RLS with no anon/authenticated policies intentionally denies direct
-- Data API access while leaving table data and privileged server access intact.
-- No production SQL was executed as part of this review.

BEGIN;
SET LOCAL lock_timeout = '5s';

REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

REVOKE ALL PRIVILEGES ON TABLE
  public."BillingHandoff",
  public."InstitutionStorageUsage",
  public."LoginRateLimit",
  public."OtpRateLimit",
  public."OtpToken",
  public."Payment",
  public."Permission",
  public."PlanFeature",
  public."PlatformAdminMfa",
  public."PlatformFeature",
  public."PlatformNotification",
  public."PlatformSetting",
  public."Staff",
  public."StorageUploadReservation",
  public."StudentEnrollmentHistory",
  public."SubscriptionCheckoutRequest",
  public."SubscriptionEvent",
  public."SubscriptionPlan",
  public."SupportTicketNote",
  public."User",
  public."_prisma_migrations",
  public.division_memberships,
  public.email_outbox_jobs,
  public.expense_categories,
  public.expense_vendors,
  public.expenses,
  public.institution_divisions,
  public.institutions,
  public.otp_rate_limits,
  public.student_import_records,
  public.teacher_bank_information,
  public.teacher_documents,
  public.teacher_portal_seed_batches,
  public.teacher_portal_seed_records,
  public.teacher_portal_seed_state,
  public.teacher_profile_correction_requests,
  public.teacher_qualifications,
  public.visitor_passes
FROM anon, authenticated;

DO $migration$
DECLARE relation_name text;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY[
    'BillingHandoff', 'InstitutionStorageUsage', 'LoginRateLimit', 'OtpRateLimit',
    'OtpToken', 'Payment', 'Permission', 'PlanFeature', 'PlatformAdminMfa',
    'PlatformFeature', 'PlatformNotification', 'PlatformSetting', 'Staff',
    'StorageUploadReservation', 'StudentEnrollmentHistory',
    'SubscriptionCheckoutRequest', 'SubscriptionEvent', 'SubscriptionPlan',
    'SupportTicketNote', 'User', '_prisma_migrations', 'division_memberships',
    'email_outbox_jobs', 'expense_categories', 'expense_vendors', 'expenses',
    'institution_divisions', 'institutions', 'otp_rate_limits',
    'student_import_records', 'teacher_bank_information', 'teacher_documents',
    'teacher_portal_seed_batches', 'teacher_portal_seed_records',
    'teacher_portal_seed_state', 'teacher_profile_correction_requests',
    'teacher_qualifications', 'visitor_passes'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', relation_name);
  END LOOP;
END
$migration$;

COMMIT;

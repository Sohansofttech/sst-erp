/**
 * SST-ERP Professional Email Templates
 *
 * Provides responsive, inline-styled HTML and plaintext templates for:
 * 1. Campus Announcements & Circulars
 * 2. Secure Account Setup & Password Invitation
 */

function escapeHtml(str: string): string {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export interface AnnouncementTemplateOptions {
  title: string;
  message: string;
  category?: string;
  institutionName?: string;
  recipientName?: string;
  senderName?: string;
  actionUrl?: string;
  date?: string;
}

export interface PasswordSetupTemplateOptions {
  name?: string;
  setupUrl: string;
  institutionName?: string;
  expiresIn?: string;
  loginUrl?: string;
}

export type SupportedRole =
  | "STUDENT"
  | "TEACHER"
  | "FACULTY"
  | "PARENT"
  | "GUARDIAN"
  | "HOD"
  | "ADMIN"
  | "INSTITUTION_ADMIN"
  | "STAFF"
  | "SUPER_ADMIN"
  | string;

export interface RoleCredentialInvitationTemplateOptions {
  name?: string;
  role: SupportedRole;
  setupUrl: string;
  loginUrl?: string;
  username?: string;
  institutionName?: string;
  expiresIn?: string;
  departmentName?: string;
}

export interface DirectMessageTemplateOptions {
  recipientName?: string;
  subject: string;
  message: string;
  senderName?: string;
  institutionName?: string;
  actionUrl?: string;
  actionLabel?: string;
}

export interface PasswordResetTemplateOptions {
  name?: string;
  resetUrl: string;
  institutionName?: string;
  expiresIn?: string;
  loginUrl?: string;
}

export interface FeeReceiptTemplateOptions {
  studentName: string;
  receiptNumber: string;
  transactionId?: string;
  amount: number | string;
  currency?: string;
  paymentDate?: string;
  paymentMethod?: string;
  feeItems?: Array<{ description: string; amount: number | string }>;
  institutionName?: string;
  downloadUrl?: string;
}

export interface AttendanceAlertTemplateOptions {
  studentName: string;
  rollNumber?: string;
  courseName?: string;
  attendancePercentage: number;
  thresholdPercentage?: number;
  institutionName?: string;
  actionUrl?: string;
  contactEmail?: string;
}

export interface PlatformAdminInvitationTemplateOptions {
  name: string;
  role: "SUPER_ADMIN";
  inviteUrl: string;
  expiresIn: string;
  supportEmail: string;
}

export interface PlatformAdminRoleAssignedTemplateOptions {
  name: string;
  email: string;
  role: "SUPER_ADMIN";
  loginUrl: string;
  supportEmail: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/**
 * Category styling configurations for announcements
 */
const CATEGORY_COLORS: Record<string, { bg: string; text: string; border: string; label: string }> = {
  ACADEMIC: { bg: "#EFF6FF", text: "#1D4ED8", border: "#BFDBFE", label: "Academic" },
  EXAMINATION: { bg: "#F5F3FF", text: "#6D28D9", border: "#DDD6FE", label: "Examination" },
  FEE: { bg: "#FFFBEB", text: "#B45309", border: "#FDE68A", label: "Fee Notice" },
  ALERT: { bg: "#FEF2F2", text: "#B91C1C", border: "#FECACA", label: "Important Alert" },
  GENERAL: { bg: "#EEF2FF", text: "#4338CA", border: "#C7D2FE", label: "Announcement" },
  ANNOUNCEMENT: { bg: "#EEF2FF", text: "#4338CA", border: "#C7D2FE", label: "Announcement" },
  EVENT: { bg: "#ECFDF5", text: "#047857", border: "#A7F3D0", label: "Campus Event" },
};

export function renderAnnouncementEmail(options: AnnouncementTemplateOptions): RenderedEmail {
  const institution = options.institutionName || "SST-ERP Campus";
  const catKey = (options.category || "GENERAL").toUpperCase();
  const catStyle = CATEGORY_COLORS[catKey] || CATEGORY_COLORS.GENERAL;
  const safeTitle = escapeHtml(options.title);
  const safeMessage = escapeHtml(options.message).replace(/\n/g, "<br />");
  const safeInstitution = escapeHtml(institution);
  const safeRecipientName = escapeHtml(options.recipientName || "SST ERP member");
  const safeSenderName = escapeHtml(options.senderName || "Sohan Soft Tech");
  const dateStr = options.date || new Date().toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  const subject = `[${catStyle.label}] ${options.title} — ${institution}`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F8FAFC; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0F172A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Header Banner -->
          <tr>
            <td style="background-color: #1E293B; padding: 24px 32px; border-bottom: 3px solid #F5A000;">
              <table role="presentation" width="100%">
                <tr>
                  <td>
                    <h2 style="margin: 0; color: #FFFFFF; font-size: 18px; font-weight: 700; letter-spacing: -0.02em;">
                      ${safeInstitution}
                    </h2>
                    <span style="color: #94A3B8; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; display: inline-block; margin-top: 4px;">
                      Campus Notification Network
                    </span>
                  </td>
                  <td align="right" style="vertical-align: middle;">
                    <span style="background-color: ${catStyle.bg}; color: ${catStyle.text}; border: 1px solid ${catStyle.border}; padding: 4px 10px; border-radius: 9999px; font-size: 11px; font-weight: 700; text-transform: uppercase;">
                      ${catStyle.label}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Content Body -->
          <tr>
            <td style="padding: 32px;">
              <div style="font-size: 12px; color: #64748B; margin-bottom: 8px; font-weight: 500;">
                Published on ${dateStr}
              </div>
              <h1 style="margin: 0 0 16px 0; color: #0F172A; font-size: 20px; font-weight: 700; line-height: 1.3;">
                ${safeTitle}
              </h1>
              <p style="margin:0 0 16px;color:#334155;font-size:14px;line-height:1.6">Hello ${safeRecipientName},</p>
              <div style="color: #334155; font-size: 14px; line-height: 1.6; margin-bottom: 24px;">
                ${safeMessage}
              </div>
              <p style="margin:0 0 16px;color:#475569;font-size:13px;line-height:1.6">Sent by <strong>${safeSenderName}</strong>.</p>

              ${options.actionUrl ? `
              <div style="margin: 28px 0 12px 0;">
                <a href="${escapeHtml(options.actionUrl)}" style="background-color: #123B5A; color: #FFFFFF; text-decoration: none; padding: 10px 20px; border-radius: 8px; font-size: 13px; font-weight: 600; display: inline-block;">
                  View Notice in Portal &rarr;
                </a>
              </div>
              ` : ""}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #F1F5F9; padding: 20px 32px; border-top: 1px solid #E2E8F0; text-align: center;">
              <p style="margin: 0; color: #64748B; font-size: 11px; line-height: 1.5;">
                You are receiving this communication as a registered member of ${safeInstitution}.<br />
                To manage your notification preferences, visit your account settings in the campus portal.
              </p>
              <p style="margin: 8px 0 0 0; color: #94A3B8; font-size: 10px;">
                &copy; ${new Date().getFullYear()} SST-ERP. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `${institution.toUpperCase()} — ${catStyle.label.toUpperCase()}
==================================================
Date: ${dateStr}
To: ${options.recipientName || "SST ERP member"}
Sent by: ${options.senderName || "Sohan Soft Tech"}
Subject: ${options.title}

${options.message}

${options.actionUrl ? `View Notice in Portal: ${options.actionUrl}\n\n` : ""}
--
You are receiving this notification as a member of ${institution}.
SST-ERP Campus Management System.`;

  return { subject, html, text };
}

export function renderPasswordSetupEmail(options: PasswordSetupTemplateOptions): RenderedEmail {
  const institution = options.institutionName || "SST-ERP Campus";
  const safeName = escapeHtml(options.name || "Member");
  const safeInstitution = escapeHtml(institution);
  const safeUrl = escapeHtml(options.setupUrl);
  const safeExpires = escapeHtml(options.expiresIn || "24 hours");
  const subject = `Action Required: Set Up Your Password — ${institution}`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Set Up Your Account Password</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F8FAFC; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0F172A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Header Banner -->
          <tr>
            <td style="background-color: #123B5A; padding: 24px 32px; border-bottom: 3px solid #F5A000;">
              <h2 style="margin: 0; color: #FFFFFF; font-size: 18px; font-weight: 700; letter-spacing: -0.02em;">
                ${safeInstitution}
              </h2>
              <span style="color: #94A3B8; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; display: inline-block; margin-top: 4px;">
                Secure Credential Onboarding
              </span>
            </td>
          </tr>

          <!-- Content Body -->
          <tr>
            <td style="padding: 32px;">
              <h1 style="margin: 0 0 16px 0; color: #0F172A; font-size: 20px; font-weight: 700;">
                Welcome, ${safeName}
              </h1>
              <p style="color: #334155; font-size: 14px; line-height: 1.6; margin: 0 0 16px 0;">
                Your account for the <strong>${safeInstitution}</strong> portal has been provisioned. To access your portal dashboard, please set up your password using the secure link below:
              </p>

              <!-- CTA Button -->
              <div style="margin: 28px 0; text-align: center;">
                <a href="${safeUrl}" style="background-color: #F5A000; color: #FFFFFF; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-size: 14px; font-weight: 700; display: inline-block; box-shadow: 0 2px 4px rgba(245, 160, 0, 0.2);">
                  Set Up Password &rarr;
                </a>
              </div>

              ${options.loginUrl ? `
              <div style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 12px 16px; margin: 16px 0; text-align: center;">
                <span style="color: #64748B; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; display: block; margin-bottom: 4px;">
                  Portal Destination
                </span>
                <a href="${escapeHtml(options.loginUrl)}" style="color: #123B5A; font-size: 13px; font-weight: 600; text-decoration: none;">
                  ${escapeHtml(options.loginUrl)} &rarr;
                </a>
              </div>
              ` : ""}

              <!-- Security Information Card -->
              <table role="presentation" width="100%" style="background-color: #FFFBEB; border: 1px solid #FDE68A; border-radius: 8px; padding: 14px 16px; margin-top: 20px;">
                <tr>
                  <td>
                    <div style="color: #92400E; font-size: 12px; font-weight: 700; margin-bottom: 4px;">
                      SECURITY NOTICE
                    </div>
                    <div style="color: #B45309; font-size: 12px; line-height: 1.5;">
                      &bull; This link expires in <strong>${safeExpires}</strong> and can only be used once.<br />
                      &bull; <strong>SST-ERP never sends plaintext passwords over email.</strong><br />
                      &bull; If you did not request this invitation, please notify your institution administrator.
                    </div>
                  </td>
                </tr>
              </table>

              <p style="color: #64748B; font-size: 12px; margin-top: 24px; line-height: 1.5;">
                If the button above does not work, copy and paste this URL into your browser:<br />
                <span style="color: #123B5A; word-break: break-all;">${safeUrl}</span>
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #F1F5F9; padding: 20px 32px; border-top: 1px solid #E2E8F0; text-align: center;">
              <p style="margin: 0; color: #64748B; font-size: 11px;">
                This is an automated system notification from ${safeInstitution}. Please do not reply directly to this email.
              </p>
              <p style="margin: 8px 0 0 0; color: #94A3B8; font-size: 10px;">
                &copy; ${new Date().getFullYear()} SST-ERP. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `WELCOME TO ${institution.toUpperCase()}
==================================================
Hello ${options.name || "Member"},

Your account has been provisioned on the campus portal.
To set up your password, please visit the following secure link:

${options.setupUrl}

${options.loginUrl ? `Portal Destination: ${options.loginUrl}\n` : ""}SECURITY NOTICE:
- This link is valid for ${options.expiresIn || "24 hours"}.
- Plaintext passwords are never sent via email for security.
- If you did not request this account, please contact your institution administrator.

--
SST-ERP Campus Management System.`;

  return { subject, html, text };
}

export function renderRoleCredentialInvitationEmail(options: RoleCredentialInvitationTemplateOptions): RenderedEmail {
  const institution = options.institutionName || "SST-ERP Campus";
  const safeName = escapeHtml(options.name || "Member");
  const safeInstitution = escapeHtml(institution);
  const safeUsername = escapeHtml(options.username || options.name || "Your registered email address");
  const safeSetupUrl = escapeHtml(options.setupUrl);
  const safeLoginUrl = options.loginUrl ? escapeHtml(options.loginUrl) : "";
  const safeExpires = escapeHtml(options.expiresIn || "24 hours");

  const roleUpper = (options.role || "STAFF").toString().toUpperCase();

  const roleLabels: Record<string, string> = {
    STUDENT: "Student Portal Access",
    TEACHER: "Teaching Faculty Portal Access",
    FACULTY: "Teaching Faculty Portal Access",
    HOD: "Head of Department (HOD) Portal Access",
    PARENT: "Parent & Guardian Portal Access",
    GUARDIAN: "Parent & Guardian Portal Access",
    ADMIN: "Institution Administrator Access",
    INSTITUTION_ADMIN: "Institution Administrator Access",
    STAFF: "Administrative Staff Access",
    SUPER_ADMIN: "Platform Super Administrator Access",
    SECURITY_SUPERVISOR: "Security Supervisor Portal Access",
    SECURITY_GUARD: "Security Guard Portal Access",
  };
  const roleLabel = roleLabels[roleUpper] || `${options.role} Portal Access`;

  const roleDescriptions: Record<string, string> = {
    STUDENT: "Your Student Portal grants you secure access to your dynamic lecture timetable, real-time attendance tracking, examination admit cards, semester results, fee payment receipts, and digital course study materials.",
    TEACHER: "Your Faculty Workspace enables you to record daily class attendance, plan curriculum deliveries, administer internal assessments, grade student submissions, and view your teaching timetable.",
    FACULTY: "Your Faculty Workspace enables you to record daily class attendance, plan curriculum deliveries, administer internal assessments, grade student submissions, and view your teaching timetable.",
    HOD: "Your Departmental Leadership Workspace enables you to oversee departmental academic planning, review and lock internal assessment (IA) marks, manage faculty workload allocations, review leave requests, and assign timetable substitutions.",
    PARENT: "Your Parent & Guardian Portal allows you to monitor your ward's daily attendance records, track academic progress and assessment results, view fee payment schedules and receipts, and receive direct campus notices.",
    GUARDIAN: "Your Parent & Guardian Portal allows you to monitor your ward's daily attendance records, track academic progress and assessment results, view fee payment schedules and receipts, and receive direct campus notices.",
    ADMIN: "Your Institutional Administration Portal grants you comprehensive access to student admissions, academic structure, timetable matrices, faculty appointments, fee management, statutory reports, and institutional governance.",
    INSTITUTION_ADMIN: "Your Institutional Administration Portal grants you comprehensive access to student admissions, academic structure, timetable matrices, faculty appointments, fee management, statutory reports, and institutional governance.",
    STAFF: "Your Administrative Staff Portal allows you to manage campus records, student inquiries, logistical operations, and administrative workflows.",
    SUPER_ADMIN: "Your Platform Administration Console provides global multi-tenant governance, institution provisioning, tenant security oversight, and comprehensive platform audit logs.",
    SECURITY_SUPERVISOR: "Your Security Supervisor Portal enables you to manage campus gate access, visitor passes, campus movement monitoring, and security staff coordination.",
    SECURITY_GUARD: "Your Security Guard Portal enables you to monitor campus gate access, manage visitor passes, and track campus movement in real-time.",
  };
  const roleDescription = roleDescriptions[roleUpper] || "Your portal grants you authenticated access to institutional campus workflows, records, and services.";

  const subject = `Welcome to ${institution} — Set Up Your ${roleLabel}`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F8FAFC; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0F172A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Header -->
          <tr>
            <td style="background-color: #123B5A; padding: 24px 32px; border-bottom: 3px solid #F5A000;">
              <h2 style="margin: 0; color: #FFFFFF; font-size: 18px; font-weight: 700; letter-spacing: -0.02em;">
                ${safeInstitution}
              </h2>
              <span style="color: #94A3B8; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; display: inline-block; margin-top: 4px;">
                ${roleLabel}
              </span>
            </td>
          </tr>

          <!-- Content -->
          <tr>
            <td style="padding: 32px;">
              <h1 style="margin: 0 0 16px 0; color: #0F172A; font-size: 20px; font-weight: 700;">
                Hello, ${safeName}
              </h1>
              <p style="color: #334155; font-size: 14px; line-height: 1.6; margin: 0 0 16px 0;">
                Your account for <strong>${safeInstitution}</strong> has been provisioned with <strong>${roleLabel}</strong>. To complete your onboarding and choose your private password, please follow the steps below:
              </p>
              <div style="background-color: #F8FAFC; border-left: 3px solid #123B5A; padding: 12px 16px; margin-bottom: 20px; border-radius: 4px;">
                <p style="margin: 0; color: #475569; font-size: 13px; line-height: 1.6;">
                  ${escapeHtml(roleDescription)}
                </p>
              </div>

              <!-- Account Credentials Box -->
              <table role="presentation" width="100%" style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 16px; margin-bottom: 24px;">
                <tr>
                  <td>
                    <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #64748B; margin-bottom: 8px;">
                      Your Account Credentials & Access
                    </div>
                    <table role="presentation" width="100%" style="font-size: 13px; line-height: 1.6;">
                      <tr>
                        <td style="width: 130px; color: #64748B; font-weight: 600;">Username / Login ID:</td>
                        <td style="color: #0F172A; font-weight: 700; font-family: monospace;">${safeUsername}</td>
                      </tr>
                      <tr>
                        <td style="color: #64748B; font-weight: 600;">Assigned Role:</td>
                        <td style="color: #123B5A; font-weight: 600;">${roleLabel}</td>
                      </tr>
                      ${options.departmentName ? `
                      <tr>
                        <td style="color: #64748B; font-weight: 600;">Department:</td>
                        <td style="color: #0F172A; font-weight: 600;">${escapeHtml(options.departmentName)}</td>
                      </tr>
                      ` : ""}
                      ${safeLoginUrl ? `
                      <tr>
                        <td style="color: #64748B; font-weight: 600;">Portal Login URL:</td>
                        <td><a href="${safeLoginUrl}" style="color: #123B5A; font-weight: 600; text-decoration: underline;">${safeLoginUrl}</a></td>
                      </tr>
                      ` : ""}
                    </table>
                  </td>
                </tr>
              </table>

              <!-- CTA Button -->
              <div style="margin: 24px 0; text-align: center;">
                <a href="${safeSetupUrl}" style="background-color: #F5A000; color: #FFFFFF; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-size: 14px; font-weight: 700; display: inline-block; box-shadow: 0 2px 4px rgba(245, 160, 0, 0.2);">
                  Set Up Your Password &rarr;
                </a>
              </div>

              <!-- First-Time Login Instructions -->
              <table role="presentation" width="100%" style="background-color: #F0FDF4; border: 1px solid #BBF7D0; border-radius: 8px; padding: 16px; margin: 20px 0;">
                <tr>
                  <td>
                    <div style="color: #166534; font-size: 12px; font-weight: 700; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.05em;">
                      First-Time Login Instructions
                    </div>
                    <ol style="margin: 0; padding-left: 20px; color: #15803D; font-size: 13px; line-height: 1.6;">
                      <li>Click the <strong>Set Up Your Password</strong> button above (valid for <strong>${safeExpires}</strong>).</li>
                      <li>Create and confirm your strong personal password.</li>
                      <li>Visit your portal login URL (${safeLoginUrl ? `<a href="${safeLoginUrl}" style="color: #166534; text-decoration: underline;">${safeLoginUrl}</a>` : "the campus login page"}) and sign in using your Login ID <strong>${safeUsername}</strong>.</li>
                    </ol>
                  </td>
                </tr>
              </table>

              <!-- Security Information Card -->
              <table role="presentation" width="100%" style="background-color: #FFFBEB; border: 1px solid #FDE68A; border-radius: 8px; padding: 14px 16px; margin-top: 16px;">
                <tr>
                  <td>
                    <div style="color: #92400E; font-size: 12px; font-weight: 700; margin-bottom: 4px;">
                      SECURITY NOTICE
                    </div>
                    <div style="color: #B45309; font-size: 12px; line-height: 1.5;">
                      &bull; This link is cryptographically signed and expires in <strong>${safeExpires}</strong>.<br />
                      &bull; <strong>SST-ERP never sends plaintext passwords over email.</strong><br />
                      &bull; Once you choose your password, this setup link is immediately invalidated.
                    </div>
                  </td>
                </tr>
              </table>

              <p style="color: #64748B; font-size: 12px; margin-top: 24px; line-height: 1.5;">
                If the button above does not work, copy and paste this URL into your browser:<br />
                <span style="color: #123B5A; word-break: break-all;">${safeSetupUrl}</span>
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #F1F5F9; padding: 20px 32px; border-top: 1px solid #E2E8F0; text-align: center;">
              <p style="margin: 0; color: #64748B; font-size: 11px;">
                This invitation was issued by an authorized administrator at ${safeInstitution}.
              </p>
              <p style="margin: 8px 0 0 0; color: #94A3B8; font-size: 10px;">
                &copy; ${new Date().getFullYear()} SST-ERP. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `WELCOME TO ${institution.toUpperCase()} — ${roleLabel.toUpperCase()}
==================================================
Hello ${options.name || "Member"},

Your account for ${institution} has been provisioned with ${roleLabel}.

${roleDescription}

ACCOUNT CREDENTIALS:
- Username / Login ID: ${options.username || options.name || "Your registered email"}
- Assigned Role: ${roleLabel}
${options.loginUrl ? `- Portal Login URL: ${options.loginUrl}\n` : ""}
PASSWORD SETUP LINK:
${options.setupUrl}

FIRST-TIME LOGIN INSTRUCTIONS:
1. Open the secure password setup link above (valid for ${options.expiresIn || "24 hours"}).
2. Create and confirm your strong personal password.
3. Sign in at ${options.loginUrl || "the campus portal login page"} using your Login ID (${options.username || "your email"}) and new password.

SECURITY NOTICE:
- This link is cryptographically signed and single-use only.
- SST-ERP never sends plaintext passwords over email for security.
- If you did not request this invitation, please contact your institution administrator immediately.

--
SST-ERP Campus Management System.`;

  return { subject, html, text };
}

export function renderDirectMessageEmail(options: DirectMessageTemplateOptions): RenderedEmail {
  const institution = options.institutionName || "SST-ERP Campus";
  const safeRecipient = escapeHtml(options.recipientName || "Member");
  const safeSender = escapeHtml(options.senderName || "Institution Administration");
  const safeInstitution = escapeHtml(institution);
  const safeMessage = escapeHtml(options.message).replace(/\n/g, "<br />");
  const safeSubject = escapeHtml(options.subject);
  const subject = `${options.subject} — ${institution}`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeSubject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F8FAFC; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0F172A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Header -->
          <tr>
            <td style="background-color: #123B5A; padding: 24px 32px; border-bottom: 3px solid #F5A000;">
              <h2 style="margin: 0; color: #FFFFFF; font-size: 18px; font-weight: 700; letter-spacing: -0.02em;">
                ${safeInstitution}
              </h2>
              <span style="color: #94A3B8; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; display: inline-block; margin-top: 4px;">
                Direct Communication &middot; From: ${safeSender}
              </span>
            </td>
          </tr>

          <!-- Content -->
          <tr>
            <td style="padding: 32px;">
              <div style="font-size: 13px; color: #64748B; margin-bottom: 8px;">
                Dear ${safeRecipient},
              </div>
              <h1 style="margin: 0 0 16px 0; color: #0F172A; font-size: 20px; font-weight: 700;">
                ${safeSubject}
              </h1>
              <div style="color: #334155; font-size: 14px; line-height: 1.6; margin-bottom: 24px;">
                ${safeMessage}
              </div>

              ${options.actionUrl ? `
              <div style="margin: 28px 0 12px 0;">
                <a href="${escapeHtml(options.actionUrl)}" style="background-color: #123B5A; color: #FFFFFF; text-decoration: none; padding: 10px 20px; border-radius: 8px; font-size: 13px; font-weight: 600; display: inline-block;">
                  ${escapeHtml(options.actionLabel || "View Details in Portal")} &rarr;
                </a>
              </div>
              ` : ""}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #F1F5F9; padding: 20px 32px; border-top: 1px solid #E2E8F0; text-align: center;">
              <p style="margin: 0; color: #64748B; font-size: 11px;">
                Sent by ${safeSender} via SST-ERP for ${safeInstitution}.
              </p>
              <p style="margin: 8px 0 0 0; color: #94A3B8; font-size: 10px;">
                &copy; ${new Date().getFullYear()} SST-ERP. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `${institution.toUpperCase()} — DIRECT COMMUNICATION
==================================================
From: ${options.senderName || "Institution Administration"}
To: ${options.recipientName || "Member"}
Subject: ${options.subject}

${options.message}

${options.actionUrl ? `${options.actionLabel || "View Details"}: ${options.actionUrl}\n\n` : ""}
--
SST-ERP Campus Management System.`;

  return { subject, html, text };
}

/**
 * 5. Password Reset Request Email Template
 * Security: Single-use, expiring link, never transmits permanent plaintext passwords.
 */
export function renderPasswordResetEmail(options: PasswordResetTemplateOptions): RenderedEmail {
  const institution = options.institutionName || "SST-ERP Campus";
  const safeName = escapeHtml(options.name || "User");
  const safeInstitution = escapeHtml(institution);
  const expiresIn = options.expiresIn || "24 hours";
  const subject = `Password Reset Request — ${institution}`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F8FAFC; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #F8FAFC; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 600px; background-color: #FFFFFF; border-radius: 12px; overflow: hidden; border: 1px solid #E2E8F0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Header -->
          <tr>
            <td style="background-color: #123B5A; padding: 24px 32px; text-align: left;">
              <div style="color: #FFFFFF; font-size: 18px; font-weight: 700; letter-spacing: 0.5px;">
                ${safeInstitution}
              </div>
              <div style="color: #94A3B8; font-size: 12px; margin-top: 4px;">
                Powered by SOHAN SOFT TECH ERP
              </div>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding: 32px;">
              <div style="font-size: 14px; color: #64748B; margin-bottom: 8px;">
                Hello ${safeName},
              </div>
              <h1 style="margin: 0 0 16px 0; color: #0F172A; font-size: 20px; font-weight: 700;">
                Password Reset Request
              </h1>
              <p style="margin: 0 0 16px 0; color: #334155; font-size: 14px; line-height: 1.6;">
                We received a request to reset the password for your account at <strong>${safeInstitution}</strong>.
              </p>
              <div style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 16px; margin: 20px 0;">
                <p style="margin: 0; font-size: 13px; color: #475569;">
                  ⏰ This link is single-use and will automatically expire in <strong>${escapeHtml(expiresIn)}</strong>.
                </p>
              </div>
              <div style="text-align: center; margin: 28px 0;">
                <a href="${escapeHtml(options.resetUrl)}" style="background-color: #F5A000; color: #FFFFFF; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-size: 14px; font-weight: 700; display: inline-block;">
                  Reset Your Password &rarr;
                </a>
              </div>
              <p style="margin: 0 0 12px 0; color: #64748B; font-size: 12px; line-height: 1.5;">
                If you did not request a password reset, you can safely ignore this email. Your current password will remain unchanged.
              </p>
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="background-color: #F1F5F9; padding: 20px 32px; border-top: 1px solid #E2E8F0; text-align: center;">
              <p style="margin: 0; color: #64748B; font-size: 11px;">
                Secure authentication notification from ${safeInstitution}.
              </p>
              <p style="margin: 6px 0 0 0; color: #94A3B8; font-size: 10px;">
                &copy; ${new Date().getFullYear()} SOHAN SOFT TECH ERP. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `${institution.toUpperCase()} — PASSWORD RESET REQUEST
==================================================
Hello ${options.name || "User"},

We received a request to reset the password for your account at ${institution}.
Reset your password by following this link:
${options.resetUrl}

This link is single-use and will automatically expire in ${expiresIn}.
If you did not request this reset, no action is needed.

--
SOHAN SOFT TECH ERP Campus Management System`;

  return { subject, html, text };
}

/**
 * 6. Fee Receipt & Payment Notification Email Template
 */
export function renderFeeReceiptEmail(options: FeeReceiptTemplateOptions): RenderedEmail {
  const institution = options.institutionName || "SST-ERP Campus";
  const safeStudent = escapeHtml(options.studentName);
  const safeReceipt = escapeHtml(options.receiptNumber);
  const safeInstitution = escapeHtml(institution);
  const currency = options.currency || "INR";
  const formattedAmount = `${currency} ${Number(options.amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
  const dateStr = options.paymentDate || new Date().toLocaleDateString("en-IN", { dateStyle: "medium" });
  const subject = `Fee Payment Receipt #${options.receiptNumber} — ${institution}`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F8FAFC; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #F8FAFC; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 600px; background-color: #FFFFFF; border-radius: 12px; overflow: hidden; border: 1px solid #E2E8F0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Header -->
          <tr>
            <td style="background-color: #065F46; padding: 24px 32px; text-align: left;">
              <div style="color: #FFFFFF; font-size: 18px; font-weight: 700;">
                ${safeInstitution}
              </div>
              <div style="color: #A7F3D0; font-size: 12px; margin-top: 4px;">
                Official Fee Payment Receipt
              </div>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding: 32px;">
              <div style="font-size: 14px; color: #64748B; margin-bottom: 8px;">
                Dear Student / Guardian,
              </div>
              <h1 style="margin: 0 0 16px 0; color: #0F172A; font-size: 20px; font-weight: 700;">
                Payment Successfully Received
              </h1>
              <p style="margin: 0 0 20px 0; color: #334155; font-size: 14px; line-height: 1.6;">
                Thank you. We have received payment for <strong>${safeStudent}</strong>. Details of the transaction are summarized below:
              </p>

              <!-- Receipt Box -->
              <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; margin: 16px 0; font-size: 13px;">
                <tr>
                  <td style="padding: 12px 16px; border-bottom: 1px solid #E2E8F0; color: #64748B;">Receipt Number:</td>
                  <td style="padding: 12px 16px; border-bottom: 1px solid #E2E8F0; font-weight: 700; color: #0F172A; text-align: right;">${safeReceipt}</td>
                </tr>
                ${options.transactionId ? `
                <tr>
                  <td style="padding: 12px 16px; border-bottom: 1px solid #E2E8F0; color: #64748B;">Transaction ID:</td>
                  <td style="padding: 12px 16px; border-bottom: 1px solid #E2E8F0; font-family: monospace; color: #0F172A; text-align: right;">${escapeHtml(options.transactionId)}</td>
                </tr>` : ""}
                <tr>
                  <td style="padding: 12px 16px; border-bottom: 1px solid #E2E8F0; color: #64748B;">Date:</td>
                  <td style="padding: 12px 16px; border-bottom: 1px solid #E2E8F0; color: #0F172A; text-align: right;">${escapeHtml(dateStr)}</td>
                </tr>
                <tr>
                  <td style="padding: 12px 16px; color: #64748B; font-weight: 700; font-size: 14px;">Total Amount Paid:</td>
                  <td style="padding: 12px 16px; font-weight: 800; font-size: 16px; color: #065F46; text-align: right;">${escapeHtml(formattedAmount)}</td>
                </tr>
              </table>

              ${options.downloadUrl ? `
              <div style="text-align: center; margin: 28px 0;">
                <a href="${escapeHtml(options.downloadUrl)}" style="background-color: #065F46; color: #FFFFFF; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-size: 13px; font-weight: 700; display: inline-block;">
                  Download Official Receipt &rarr;
                </a>
              </div>` : ""}

              <p style="margin: 16px 0 0 0; color: #64748B; font-size: 12px;">
                Please retain this receipt for your records. For questions regarding your fee account, please contact the institution finance office.
              </p>
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="background-color: #F1F5F9; padding: 20px 32px; border-top: 1px solid #E2E8F0; text-align: center;">
              <p style="margin: 0; color: #64748B; font-size: 11px;">
                Electronic fee acknowledgement generated by SST-ERP for ${safeInstitution}.
              </p>
              <p style="margin: 6px 0 0 0; color: #94A3B8; font-size: 10px;">
                Powered by SOHAN SOFT TECH ERP
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `${institution.toUpperCase()} — FEE PAYMENT RECEIPT
==================================================
Student: ${options.studentName}
Receipt Number: ${options.receiptNumber}
${options.transactionId ? `Transaction ID: ${options.transactionId}\n` : ""}Date: ${dateStr}
Amount Paid: ${formattedAmount}
${options.paymentMethod ? `Payment Method: ${options.paymentMethod}\n` : ""}
${options.downloadUrl ? `Download Link: ${options.downloadUrl}\n\n` : ""}
Please retain this receipt for your records.
--
Powered by SOHAN SOFT TECH ERP`;

  return { subject, html, text };
}

/**
 * 7. Attendance Alert Email Template
 */
export function renderAttendanceAlertEmail(options: AttendanceAlertTemplateOptions): RenderedEmail {
  const institution = options.institutionName || "SST-ERP Campus";
  const safeStudent = escapeHtml(options.studentName);
  const safeInstitution = escapeHtml(institution);
  const pct = options.attendancePercentage.toFixed(1);
  const threshold = options.thresholdPercentage || 75;
  const isSevere = options.attendancePercentage < threshold;
  const subject = `[Attendance Notice] Attendance Update for ${options.studentName} — ${institution}`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F8FAFC; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #F8FAFC; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 600px; background-color: #FFFFFF; border-radius: 12px; overflow: hidden; border: 1px solid #E2E8F0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Header -->
          <tr>
            <td style="background-color: ${isSevere ? "#991B1B" : "#1E3A8A"}; padding: 24px 32px; text-align: left;">
              <div style="color: #FFFFFF; font-size: 18px; font-weight: 700;">
                ${safeInstitution}
              </div>
              <div style="color: #FCA5A5; font-size: 12px; margin-top: 4px;">
                Academic Attendance Advisory
              </div>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding: 32px;">
              <div style="font-size: 14px; color: #64748B; margin-bottom: 8px;">
                Dear Parent / Student,
              </div>
              <h1 style="margin: 0 0 16px 0; color: #0F172A; font-size: 20px; font-weight: 700;">
                Current Attendance Status: ${pct}%
              </h1>
              <p style="margin: 0 0 16px 0; color: #334155; font-size: 14px; line-height: 1.6;">
                This notice is to inform you regarding the current academic attendance record for <strong>${safeStudent}</strong>${options.rollNumber ? ` (${escapeHtml(options.rollNumber)})` : ""}.
              </p>

              <!-- Status Card -->
              <div style="background-color: ${isSevere ? "#FEF2F2" : "#EFF6FF"}; border: 1px solid ${isSevere ? "#FECACA" : "#BFDBFE"}; border-radius: 8px; padding: 18px; margin: 20px 0;">
                <div style="font-size: 13px; color: ${isSevere ? "#991B1B" : "#1E40AF"}; font-weight: 600;">
                  ${isSevere ? `⚠️ Attendance is below the required ${threshold}% threshold.` : "✓ Current attendance is within standard academic criteria."}
                </div>
                <div style="font-size: 24px; font-weight: 800; color: ${isSevere ? "#B91C1C" : "#1D4ED8"}; margin-top: 8px;">
                  ${pct}% <span style="font-size: 13px; font-weight: 400; color: #64748B;">(Mandatory: ${threshold}%)</span>
                </div>
              </div>

              ${options.actionUrl ? `
              <div style="text-align: center; margin: 24px 0;">
                <a href="${escapeHtml(options.actionUrl)}" style="background-color: #123B5A; color: #FFFFFF; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-size: 13px; font-weight: 700; display: inline-block;">
                  View Attendance Details in Portal &rarr;
                </a>
              </div>` : ""}

              ${options.contactEmail ? `
              <p style="margin: 16px 0 0 0; color: #64748B; font-size: 12px;">
                For attendance corrections or medical leaves, please contact your Class Teacher or Head of Department at <a href="mailto:${escapeHtml(options.contactEmail)}" style="color: #1D4ED8;">${escapeHtml(options.contactEmail)}</a>.
              </p>` : ""}
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="background-color: #F1F5F9; padding: 20px 32px; border-top: 1px solid #E2E8F0; text-align: center;">
              <p style="margin: 0; color: #64748B; font-size: 11px;">
                Academic notification generated by SST-ERP for ${safeInstitution}.
              </p>
              <p style="margin: 6px 0 0 0; color: #94A3B8; font-size: 10px;">
                Powered by SOHAN SOFT TECH ERP
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `${institution.toUpperCase()} — ATTENDANCE ADVISORY
==================================================
Student: ${options.studentName}${options.rollNumber ? ` (${options.rollNumber})` : ""}
Current Attendance: ${pct}%
Required Threshold: ${threshold}%

${isSevere ? "WARNING: Attendance is below the mandatory academic threshold." : "Attendance is within regular academic standards."}

${options.actionUrl ? `View Details: ${options.actionUrl}\n` : ""}${options.contactEmail ? `Contact: ${options.contactEmail}\n` : ""}
--
Powered by SOHAN SOFT TECH ERP`;

  return { subject, html, text };
}

export function renderPlatformAdminInvitationEmail(options: PlatformAdminInvitationTemplateOptions): RenderedEmail {
  const safeName = escapeHtml(options.name);
  const safeRole = "Platform Administrator (Super Admin)";
  const safeInviteUrl = escapeHtml(options.inviteUrl);
  const safeExpiry = escapeHtml(options.expiresIn);
  const safeSupportEmail = escapeHtml(options.supportEmail);
  const subject = "Invitation to SST ERP Platform Administrator Access";
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${subject}</title></head>
<body style="margin:0;background:#f1f5f9;color:#0f172a;font-family:Arial,Helvetica,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px;background:#f1f5f9">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border:1px solid #dbe3ec;border-radius:10px;overflow:hidden">
        <tr><td style="background:#123b5a;border-bottom:4px solid #f5a000;padding:24px 30px;color:#fff">
          <div style="font-size:12px;letter-spacing:1.4px;font-weight:700;color:#f5a000">SOHAN SOFT TECH</div>
          <div style="font-size:20px;font-weight:700;margin-top:6px">SST ERP</div>
        </td></tr>
        <tr><td style="padding:30px">
          <h1 style="font-size:22px;line-height:1.3;margin:0 0 16px">You are invited, ${safeName}</h1>
          <p style="font-size:15px;line-height:1.65;color:#334155;margin:0 0 14px">A Super Admin has invited you to join SST ERP as a <strong>${safeRole}</strong>.</p>
          <p style="font-size:14px;line-height:1.6;color:#475569;margin:0 0 22px">Accept the invitation to verify your email, choose your password, and activate your account. Your assigned role is <strong>Super Admin</strong>.</p>
          <p style="margin:0 0 24px"><a href="${safeInviteUrl}" style="display:inline-block;background:#123b5a;color:#fff;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:6px">Accept Invitation</a></p>
          <p style="font-size:13px;line-height:1.6;color:#475569;margin:0 0 12px">This single-use invitation link expires after ${safeExpiry}. If it expires, ask a Super Admin to issue a new invitation.</p>
          <div style="border-top:1px solid #e2e8f0;padding-top:16px;margin-top:18px">
            <p style="font-size:12px;line-height:1.6;color:#64748b;margin:0">Security: this link is intended only for the invited recipient. Do not forward it. Sohan Soft Tech will never ask you to share your password. If you did not expect this invitation, do not use the link and contact <a href="mailto:${safeSupportEmail}" style="color:#123b5a">${safeSupportEmail}</a>.</p>
          </div>
        </td></tr>
        <tr><td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 30px;color:#64748b;font-size:12px">Sohan Soft Tech · SST ERP<br><a href="mailto:${safeSupportEmail}" style="color:#123b5a">${safeSupportEmail}</a></td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  const text = `SOHAN SOFT TECH — SST ERP\n\nHello ${options.name},\n\nYou are invited to join SST ERP as a ${safeRole}. Accept the invitation to verify your email, choose your password, and activate your account.\n\nAccept Invitation: ${options.inviteUrl}\n\nThis single-use invitation link expires after ${options.expiresIn}. If it expires, ask a Super Admin to issue a new invitation.\n\nSecurity: this link is intended only for you. Do not forward it. Sohan Soft Tech will never ask you to share your password. If you did not expect this invitation, do not use the link and contact ${options.supportEmail}.\n\nSohan Soft Tech · SST ERP`;
  return { subject, html, text };
}

export function renderPlatformAdminRoleAssignedEmail(options: PlatformAdminRoleAssignedTemplateOptions): RenderedEmail {
  const safeName = escapeHtml(options.name);
  const safeEmail = escapeHtml(options.email);
  const safeLoginUrl = escapeHtml(options.loginUrl);
  const safeSupportEmail = escapeHtml(options.supportEmail);
  const subject = "SST ERP Platform Administrator (Super Admin) Role Assigned";
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${subject}</title></head>
<body style="margin:0;background:#f1f5f9;color:#0f172a;font-family:Arial,Helvetica,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px;background:#f1f5f9">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border:1px solid #dbe3ec;border-radius:10px;overflow:hidden">
        <tr><td style="background:#123b5a;border-bottom:4px solid #f5a000;padding:24px 30px;color:#fff">
          <div style="font-size:12px;letter-spacing:1.4px;font-weight:700;color:#f5a000">SOHAN SOFT TECH</div>
          <div style="font-size:20px;font-weight:700;margin-top:6px">SST ERP</div>
        </td></tr>
        <tr><td style="padding:30px">
          <h1 style="font-size:22px;line-height:1.3;margin:0 0 16px">Super Admin Privileges Granted, ${safeName}</h1>
          <p style="font-size:15px;line-height:1.65;color:#334155;margin:0 0 14px">Your existing SST ERP account (<strong>${safeEmail}</strong>) has been assigned the <strong>Platform Administrator (Super Admin)</strong> role.</p>
          <p style="font-size:14px;line-height:1.6;color:#475569;margin:0 0 22px">Your existing account identity, password, institution memberships, and institution permissions have been preserved without change.</p>
          <p style="margin:0 0 24px"><a href="${safeLoginUrl}" style="display:inline-block;background:#123b5a;color:#fff;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:6px">Sign In to Super Admin Portal</a></p>
          <div style="border-top:1px solid #e2e8f0;padding-top:16px;margin-top:18px">
            <p style="font-size:12px;line-height:1.6;color:#64748b;margin:0">Security: sign in using your existing password. Sohan Soft Tech will never ask you to share your password. If you did not expect this privilege update, contact <a href="mailto:${safeSupportEmail}" style="color:#123b5a">${safeSupportEmail}</a> immediately.</p>
          </div>
        </td></tr>
        <tr><td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 30px;color:#64748b;font-size:12px">Sohan Soft Tech · SST ERP<br><a href="mailto:${safeSupportEmail}" style="color:#123b5a">${safeSupportEmail}</a></td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  const text = `SOHAN SOFT TECH — SST ERP\n\nHello ${options.name},\n\nYour existing SST ERP account (${options.email}) has been assigned the Platform Administrator (Super Admin) role.\n\nYour existing account identity, password, institution memberships, and institution permissions have been preserved without change.\n\nSign in to Super Admin Portal: ${options.loginUrl}\n\nSecurity: sign in using your existing password. Sohan Soft Tech will never ask you to share your password. If you did not expect this privilege update, contact ${options.supportEmail} immediately.\n\nSohan Soft Tech · SST ERP`;
  return { subject, html, text };
}

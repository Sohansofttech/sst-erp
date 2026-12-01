import { institutionInvitationEmail } from "@/lib/email/institution-invitation-template";
import { sendEmail } from "@/lib/services/email.service";

type SendInvitationInput = {
  to: string;
  institutionId?: string;
  institutionName: string;
  institutionCode: string;
  administratorName: string;
  activationUrl: string;
  expiresAt: Date;
};

export type EmailSendResult = { sent: true; fallbackUsed?: boolean } | { sent: false; reason: string };

export async function sendInstitutionInvitationEmail(input: SendInvitationInput, send = sendEmail): Promise<EmailSendResult> {
  const message = institutionInvitationEmail(input);

  const res = await send({
    to: input.to,
    subject: message.subject,
    html: message.html,
    text: message.text,
    institutionId: input.institutionId,
    purpose: "INVITATION",
    allowFallback: true,
  });

  if (!res.success) {
    const reasons: Record<string, string> = {
      PROVIDER_NOT_CONFIGURED: "Invitation email provider or sender is not configured.",
      SENDER_NOT_CONFIGURED: "Invitation email provider or sender is not configured.",
      HTTP_401: "The email provider rejected its API key. Check RESEND_API_KEY.",
      HTTP_403: "The email provider rejected the sender or recipient. Check the verified sender domain and provider account restrictions.",
      HTTP_422: "The email provider rejected the invitation details. Check the sender and administrator email addresses.",
      HTTP_429: "The email provider rate limit was reached. Retry the invitation later.",
    };
    return {
      sent: false,
      reason: (res.code && reasons[res.code]) || "Invitation email delivery failed. Check the email provider configuration and server logs.",
    };
  }
  if (res.status !== "PROVIDER_ACCEPTED" && res.status !== "DELIVERY_CONFIRMED") {
    return { sent: false, reason: "The email provider has not confirmed acceptance of the invitation." };
  }
  if (res.simulated || res.provider === "ethereal" || res.provider === "simulated") {
    return { sent: false, reason: "Invitation was only sent to a test transport, not to the administrator." };
  }

  return { sent: true, fallbackUsed: res.fallbackUsed };
}

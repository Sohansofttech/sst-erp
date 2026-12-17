import { createHash } from "node:crypto";

export function stableAnnouncementUuid(value: string): string {
  const bytes = createHash("sha256").update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function getAnnouncementNotificationId(announcementId: string, applicationInstitutionId: string): string {
  return stableAnnouncementUuid(`sst-platform-announcement:${announcementId}:${applicationInstitutionId}`);
}

export function getAnnouncementEmailDeliveryId(announcementId: string, applicationInstitutionId: string, userId: string): string {
  return stableAnnouncementUuid(`sst-platform-announcement-email:${announcementId}:${applicationInstitutionId}:${userId}`);
}

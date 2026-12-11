import { setBoundedMap } from "@/lib/cache/bounded-cache";
import type { InstitutionProfile } from "@/types/institution";

const settingsProfileRegistry = new Map<string, InstitutionProfile>();
const MAX_SETTINGS_REGISTRY = 500;

export function getCachedAdminSettingsProfile(
  institutionId: string
): InstitutionProfile | undefined {
  return settingsProfileRegistry.get(institutionId);
}

export function setCachedAdminSettingsProfile(
  institutionId: string,
  profile: InstitutionProfile
): void {
  setBoundedMap(
    settingsProfileRegistry,
    institutionId,
    profile,
    MAX_SETTINGS_REGISTRY
  );
}

export function invalidateAdminSettingsProfileCache(
  institutionId?: string
): void {
  if (!institutionId) {
    settingsProfileRegistry.clear();
    return;
  }
  settingsProfileRegistry.delete(institutionId);
}

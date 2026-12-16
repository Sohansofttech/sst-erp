/**
 * Centralized Multi-Tenant Institution Branding Read Resolver (Phase 1)
 *
 * Precedence Rules (read-only, never mutates or overwrites DB records):
 * 1. Display Name:
 *    InstitutionBranding.displayName (non-empty)
 *      > Institution.name
 *      > PlatformInstitution.name
 *      > fallbackName
 *      > "Campus Portal"
 * 2. Code & Slug:
 *    Institution.code / PlatformInstitution.code
 *    Institution.slug / PlatformInstitution.slug
 * 3. Logo URL:
 *    InstitutionBranding.logoUrl (non-empty)
 *      > Institution.logoUrl (non-empty)
 *      > null
 * 4. Colors & 9-Token InstitutionThemeConfig:
 *    Base: DEFAULT_INSTITUTION_THEME
 *      + InstitutionBranding (primaryColor -> sidebarBackground;
 *        secondaryColor -> primaryButtonColor, activeSidebarNav, accentColor)
 *      + PlatformSetting ("theme:${institutionId}") validated hex tokens
 *        (highest precedence for Institution Admin customizer overrides)
 */

import crypto from "crypto";
import type { Prisma } from "@prisma/client";
import db from "@/lib/db";
import { setBoundedMap } from "@/lib/cache/bounded-cache";
import { invalidateAdminSettingsProfileCache } from "@/lib/cache/settings-cache";
import {
  DEFAULT_INSTITUTION_THEME,
  InstitutionThemeConfig,
  MAX_INSTITUTION_LOGO_BYTES,
  isValidHex,
  normalizeHex,
} from "@/lib/theme-utils";
import { isSafeRemoteImageUrlSyntax } from "@/lib/services/safe-remote-image";
export const MAX_LOGO_BYTES = MAX_INSTITUTION_LOGO_BYTES;
export const BRANDING_STORAGE_BUCKET =
  process.env.SUPABASE_BRANDING_BUCKET || "course-materials";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// These Maps are process-local: mutations invalidate the current worker and
// other workers converge through the TTLs. The public API also permits a
// 30-second shared-cache age and 60 seconds of stale-while-revalidate.
const PUBLIC_INSTITUTION_CACHE_TTL_MS = 30_000;
const RESOLVED_BRANDING_CACHE_TTL_MS = 60_000;
const publicInstitutionCache = new Map<
  string,
  { payload: Record<string, unknown>; institutionId?: string | null; timestamp: number }
>();

interface CachedBrandingEntry {
  institutionId: string;
  brandingDisplayName: string | null;
  instName: string | null;
  institutionType: string | null;
  code: string | null;
  slug: string | null;
  logoUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  themeConfig: InstitutionThemeConfig;
  timestamp: number;
}

const resolvedBrandingCache = new Map<string, CachedBrandingEntry>();
const inFlightBranding = new Map<string, Promise<CachedBrandingEntry>>();

export function getCachedPublicInstitution(
  cacheKey: string
): Record<string, unknown> | null {
  const entry = publicInstitutionCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.timestamp >= PUBLIC_INSTITUTION_CACHE_TTL_MS) {
    publicInstitutionCache.delete(cacheKey);
    return null;
  }
  return entry.payload;
}

export function setCachedPublicInstitution(
  cacheKey: string,
  payload: Record<string, unknown>,
  institutionId?: string | null
): void {
  setBoundedMap(
    publicInstitutionCache,
    cacheKey,
    { payload, institutionId, timestamp: Date.now() },
    500,
    (v, now) => now - v.timestamp >= PUBLIC_INSTITUTION_CACHE_TTL_MS
  );
}

export class BrandingValidationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "BrandingValidationError";
    this.statusCode = statusCode;
  }
}

export function invalidatePublicInstitutionCache(institutionId?: string): void {
  invalidateAdminSettingsProfileCache(institutionId);
  if (!institutionId) {
    publicInstitutionCache.clear();
    resolvedBrandingCache.clear();
    return;
  }
  resolvedBrandingCache.delete(institutionId);
  for (const [key, entry] of publicInstitutionCache.entries()) {
    if (key === "default" || entry.institutionId === institutionId) {
      publicInstitutionCache.delete(key);
    }
  }
}

async function invalidateAllPortalBrandingCaches(institutionId: string): Promise<void> {
  invalidatePublicInstitutionCache(institutionId);
  try {
    const { invalidateTeacherLayoutCache } = await import("@/lib/cache/layout-cache");
    await invalidateTeacherLayoutCache(institutionId);
  } catch {
    // Non-fatal in isolated unit-test environments without layout cache deps
  }
}

export interface ResolvedInstitutionBranding {
  institutionId: string;
  displayName: string;
  institutionType?: string | null;
  code: string | null;
  slug: string | null;
  logoUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  themeConfig: InstitutionThemeConfig;
}

function nonEmpty(val?: string | null): string | null {
  const trimmed = typeof val === "string" ? val.trim() : "";
  return trimmed.length > 0 ? trimmed : null;
}

function mergeValidatedTheme(
  base: InstitutionThemeConfig,
  candidate: unknown
): InstitutionThemeConfig {
  if (!candidate || typeof candidate !== "object") {
    return base;
  }
  const raw = candidate as Record<string, unknown>;
  const pickHex = (key: keyof Omit<InstitutionThemeConfig, "chartPalette">, fallback: string) => {
    const val = raw[key];
    return typeof val === "string" && isValidHex(val) ? val : fallback;
  };

  const chartPalette =
    Array.isArray(raw.chartPalette) &&
    raw.chartPalette.length > 0 &&
    raw.chartPalette.every((c) => typeof c === "string" && isValidHex(c))
      ? (raw.chartPalette as string[])
      : base.chartPalette;

  return {
    sidebarBackground: pickHex("sidebarBackground", base.sidebarBackground),
    primaryButtonColor: pickHex("primaryButtonColor", base.primaryButtonColor),
    activeSidebarNav: pickHex("activeSidebarNav", base.activeSidebarNav),
    workspaceBackground: pickHex("workspaceBackground", base.workspaceBackground),
    cardBackground: pickHex("cardBackground", base.cardBackground),
    primaryTextColor: pickHex("primaryTextColor", base.primaryTextColor),
    secondaryTextColor: pickHex("secondaryTextColor", base.secondaryTextColor),
    accentColor: pickHex("accentColor", base.accentColor),
    chartPalette,
  };
}

export interface PreloadedBrandingRecords {
  institution?: {
    name?: string | null;
    type?: string | null;
    code?: string | null;
    slug?: string | null;
    logoUrl?: string | null;
  } | null;
  branding?: {
    displayName?: string | null;
    logoUrl?: string | null;
    primaryColor?: string | null;
    secondaryColor?: string | null;
  } | null;
}

async function resolveBrandingUncached(
  institutionId: string,
  preloaded?: PreloadedBrandingRecords
): Promise<CachedBrandingEntry> {
  const isUuid = UUID_REGEX.test(institutionId);
  const settingKey = `theme:${institutionId}`;

  const [inst, branding, themeRows] = await Promise.all([
    preloaded && "institution" in preloaded
      ? Promise.resolve(preloaded.institution ?? null)
      : db.institution
          .findUnique({
            where: { id: institutionId },
            select: { name: true, type: true, code: true, slug: true, logoUrl: true },
          })
          .catch(() => null),
    preloaded && "branding" in preloaded
      ? Promise.resolve(preloaded.branding ?? null)
      : isUuid
        ? db.institutionBranding
            .findUnique({
              where: { institutionId },
              select: {
                displayName: true,
                logoUrl: true,
                primaryColor: true,
                secondaryColor: true,
              },
            })
            .catch(() => null)
        : Promise.resolve(null),
    db.$queryRaw<Array<{ value: unknown }>>`
      SELECT value FROM "PlatformSetting" WHERE key = ${settingKey} LIMIT 1
    `.catch(() => [] as Array<{ value: unknown }>),
  ]);

  let instName: string | null = nonEmpty(inst?.name);
  const instType: string | null = nonEmpty((inst as any)?.type);
  let instCode: string | null = nonEmpty(inst?.code);
  let instSlug: string | null = nonEmpty(inst?.slug);
  const instLogoUrl: string | null = nonEmpty(inst?.logoUrl);

  if (isUuid && (!instName || !instCode || !instSlug)) {
    try {
      const platInst = await db.platformInstitution.findUnique({
        where: { id: institutionId },
        select: { name: true, code: true, slug: true },
      });
      if (platInst) {
        instName = instName || nonEmpty(platInst.name);
        instCode = instCode || nonEmpty(platInst.code);
        instSlug = instSlug || nonEmpty(platInst.slug);
      }
    } catch {
      // Non-fatal fallback
    }
  }

  let brandingDisplayName: string | null = null;
  let brandingLogoUrl: string | null = null;
  let brandingPrimary: string | null = null;
  let brandingSecondary: string | null = null;

  if (branding) {
    brandingDisplayName = nonEmpty(branding.displayName);
    brandingLogoUrl = nonEmpty(branding.logoUrl);
    brandingPrimary =
      typeof branding.primaryColor === "string" && isValidHex(branding.primaryColor)
        ? branding.primaryColor
        : null;
    brandingSecondary =
      typeof branding.secondaryColor === "string" && isValidHex(branding.secondaryColor)
        ? branding.secondaryColor
        : null;
  }

  let themeConfig: InstitutionThemeConfig = {
    ...DEFAULT_INSTITUTION_THEME,
    ...(brandingPrimary ? { sidebarBackground: brandingPrimary } : {}),
    ...(brandingSecondary
      ? {
          primaryButtonColor: brandingSecondary,
          activeSidebarNav: brandingSecondary,
          accentColor: brandingSecondary,
        }
      : {}),
  };

  if (themeRows && themeRows.length > 0 && themeRows[0]?.value) {
    themeConfig = mergeValidatedTheme(themeConfig, themeRows[0].value);
  }

  const logoUrl = brandingLogoUrl || instLogoUrl || null;
  const primaryColor =
    themeConfig.sidebarBackground ||
    brandingPrimary ||
    DEFAULT_INSTITUTION_THEME.sidebarBackground;
  const secondaryColor =
    themeConfig.primaryButtonColor ||
    brandingSecondary ||
    DEFAULT_INSTITUTION_THEME.primaryButtonColor;

  return {
    institutionId,
    brandingDisplayName,
    instName,
    institutionType: instType,
    code: instCode,
    slug: instSlug,
    logoUrl,
    primaryColor,
    secondaryColor,
    themeConfig,
    timestamp: Date.now(),
  };
}

export async function resolveInstitutionBranding(
  institutionId: string,
  fallbackName?: string | null,
  preloaded?: PreloadedBrandingRecords
): Promise<ResolvedInstitutionBranding> {
  let entry: CachedBrandingEntry;

  if (preloaded) {
    entry = await resolveBrandingUncached(institutionId, preloaded);
  } else {
    const cached = resolvedBrandingCache.get(institutionId);
    if (cached && Date.now() - cached.timestamp < RESOLVED_BRANDING_CACHE_TTL_MS) {
      entry = cached;
    } else {
      const existingPromise = inFlightBranding.get(institutionId);
      if (existingPromise) {
        entry = await existingPromise;
      } else {
        const promise = resolveBrandingUncached(institutionId)
          .then((resolved) => {
            setBoundedMap(
              resolvedBrandingCache,
              institutionId,
              resolved,
              500,
              (v, now) => now - v.timestamp >= RESOLVED_BRANDING_CACHE_TTL_MS
            );
            return resolved;
          })
          .finally(() => {
            inFlightBranding.delete(institutionId);
          });
        inFlightBranding.set(institutionId, promise);
        entry = await promise;
      }
    }
  }

  const displayName =
    entry.brandingDisplayName ||
    entry.instName ||
    nonEmpty(fallbackName) ||
    "Campus Portal";

  return {
    institutionId: entry.institutionId,
    displayName,
    institutionType: entry.institutionType,
    code: entry.code,
    slug: entry.slug,
    logoUrl: entry.logoUrl,
    primaryColor: entry.primaryColor,
    secondaryColor: entry.secondaryColor,
    themeConfig: entry.themeConfig,
  };
}

export interface BrandingStorageClient {
  storage: {
    from: (bucket: string) => {
      upload: (
        path: string,
        data: Buffer,
        options: { contentType: string; upsert: boolean }
      ) => Promise<{ error: { message?: string } | null }>;
      getPublicUrl: (path: string) => { data: { publicUrl: string } };
      remove: (
        paths: string[]
      ) => Promise<{ error: { message?: string } | null }>;
    };
  };
}

export function extractBrandingStorageObjectPath(
  logoUrl: string | null | undefined,
  institutionId: string,
  bucket: string = BRANDING_STORAGE_BUCKET
): string | null {
  if (!logoUrl || !institutionId || !bucket) return null;
  let parsed: URL;
  try {
    parsed = new URL(logoUrl);
  } catch {
    return null;
  }
  const escapedBucket = bucket.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = parsed.pathname.match(
    new RegExp(`/storage/v1/object/(?:public|authenticated|sign)/${escapedBucket}/(.+)$`)
  );
  if (!match || !match[1]) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  if (!decoded || decoded.includes("..") || decoded.startsWith("/")) {
    return null;
  }
  const expectedPrefix = `${institutionId}/branding/`;
  if (!decoded.startsWith(expectedPrefix)) {
    return null;
  }
  return decoded;
}

async function tryRemoveStorageObject(
  storageClient: BrandingStorageClient,
  objectPath: string,
  reason: string
): Promise<void> {
  try {
    const { error } = await storageClient.storage
      .from(BRANDING_STORAGE_BUCKET)
      .remove([objectPath]);
    if (error) {
      console.warn(
        `[Branding Storage] Failed to remove ${reason} object "${objectPath}":`,
        error.message || error
      );
    }
  } catch (err) {
    console.warn(
      `[Branding Storage] Exception removing ${reason} object "${objectPath}":`,
      err instanceof Error ? err.message : err
    );
  }
}

export interface SaveInstitutionBrandingInput {
  institutionId: string;
  displayName?: string | null;
  logoUrl?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  themeConfig?: InstitutionThemeConfig | null;
  currentBranding?: ResolvedInstitutionBranding;
}

export function isAllowedRemoteLogoHost(hostname: string): boolean {
  const host = hostname.trim();
  return Boolean(host) && isSafeRemoteImageUrlSyntax(`https://${host}/`);
}

export function isSafeRemoteLogoUrl(raw?: string | null): boolean {
  return typeof raw === "string" && isSafeRemoteImageUrlSyntax(raw.trim());
}

export function validateBrandingLogoUrl(raw?: string | null): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  if (/^data:/i.test(trimmed)) {
    throw new BrandingValidationError(
      "Base64 data URLs are not allowed for institution logos. Upload the image file or provide an HTTPS URL.",
      400
    );
  }
  if (/^blob:/i.test(trimmed)) {
    throw new BrandingValidationError(
      "Temporary browser blob URLs cannot be saved. Upload the image file or provide an HTTPS URL.",
      400
    );
  }
  if (/^[a-zA-Z]:[\\/]|^\\\\|^file:/i.test(trimmed)) {
    throw new BrandingValidationError(
      "Local filesystem paths (e.g. C:\\... or file://) cannot be used as a public logo URL. Use Browse Image to upload the file instead.",
      400
    );
  }
  if (trimmed.length > 2048) {
    throw new BrandingValidationError("Logo URL exceeds maximum allowed length.", 400);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BrandingValidationError(
      "Invalid logo URL format. Enter a valid HTTPS image URL or upload an image file.",
      400
    );
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new BrandingValidationError(
      "Invalid logo URL protocol. Only HTTPS and HTTP URLs are permitted.",
      400
    );
  }
  if (!isSafeRemoteLogoUrl(trimmed)) {
    throw new BrandingValidationError(
      "Local, reserved, or internal network URLs cannot be used as institution logos.",
      400
    );
  }
  return parsed.toString();
}

const ALLOWED_LOGO_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp"]);
const ALLOWED_LOGO_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export function validateBrandingLogoExtension(
  filename?: string | null,
  detectedExt?: "png" | "jpg" | "webp"
): void {
  if (!filename || typeof filename !== "string") return;
  const trimmed = filename.trim();
  if (!trimmed) return;
  const base = trimmed.split(/[\\/]/).pop() || trimmed;
  const dotIdx = base.lastIndexOf(".");
  const ext = dotIdx >= 0 ? base.slice(dotIdx + 1).toLowerCase() : "";
  if (!ext || !ALLOWED_LOGO_EXTENSIONS.has(ext)) {
    throw new BrandingValidationError(
      "Unsupported file extension. Only .png, .jpg, .jpeg, and .webp logo files are allowed.",
      415
    );
  }
  if (detectedExt) {
    const normalized = ext === "jpeg" ? "jpg" : ext;
    if (normalized !== detectedExt) {
      throw new BrandingValidationError(
        `File extension .${ext} does not match the actual image format (${detectedExt.toUpperCase()}).`,
        415
      );
    }
  }
}

export function validateBrandingLogoBuffer(buffer: Buffer): {
  ext: "png" | "jpg" | "webp";
  contentType: string;
} {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new BrandingValidationError("Logo file is empty.", 400);
  }
  if (buffer.length > MAX_LOGO_BYTES) {
    throw new BrandingValidationError("Logo file exceeds the 2 MB maximum size limit.", 413);
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: "png", contentType: "image/png" };
  }

  // JPEG: FF D8 FF
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return { ext: "jpg", contentType: "image/jpeg" };
  }

  // WebP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: "webp", contentType: "image/webp" };
  }

  throw new BrandingValidationError(
    "Unsupported or invalid image file. Only verified PNG, JPEG, and WebP images are allowed.",
    415
  );
}

export async function saveInstitutionBranding(
  input: SaveInstitutionBrandingInput
): Promise<ResolvedInstitutionBranding> {
  const { institutionId } = input;
  const isUuid = UUID_REGEX.test(institutionId);
  const current = input.currentBranding || (await resolveInstitutionBranding(institutionId));

  const nextDisplayName =
    input.displayName !== undefined
      ? nonEmpty(input.displayName) || current.displayName
      : current.displayName;

  const nextLogoUrl =
    input.logoUrl !== undefined
      ? validateBrandingLogoUrl(input.logoUrl)
      : current.logoUrl;

  let nextTheme: InstitutionThemeConfig = current.themeConfig;
  if (input.themeConfig) {
    nextTheme = mergeValidatedTheme(current.themeConfig, input.themeConfig);
  }
  if (input.primaryColor && isValidHex(input.primaryColor)) {
    const p = normalizeHex(input.primaryColor);
    nextTheme = { ...nextTheme, sidebarBackground: p };
  }
  if (input.secondaryColor && isValidHex(input.secondaryColor)) {
    const s = normalizeHex(input.secondaryColor);
    nextTheme = {
      ...nextTheme,
      primaryButtonColor: s,
      activeSidebarNav: s,
      accentColor: s,
    };
  }

  const nextPrimary = normalizeHex(
    nextTheme.sidebarBackground || DEFAULT_INSTITUTION_THEME.sidebarBackground
  );
  const nextSecondary = normalizeHex(
    nextTheme.primaryButtonColor || DEFAULT_INSTITUTION_THEME.primaryButtonColor
  );

  await db.$transaction(async (tx) => {
    const existingInst = await tx.institution.findUnique({
      where: { id: institutionId },
      select: { id: true },
    });
    const existingPlatformInst = isUuid
      ? await tx.platformInstitution.findUnique({
          where: { id: institutionId },
          select: { id: true },
        })
      : null;

    if (!existingInst && !existingPlatformInst) {
      throw new Error("Institution not found for branding update.");
    }

    // InstitutionBranding belongs to PlatformInstitution. Legacy tenants with
    // only an Institution row use the existing Institution.logoUrl field.
    if (isUuid && existingPlatformInst) {
      await tx.institutionBranding.upsert({
        where: { institutionId },
        update: {
          ...(input.displayName !== undefined ? { displayName: nextDisplayName } : {}),
          ...(input.logoUrl !== undefined ? { logoUrl: nextLogoUrl } : {}),
          primaryColor: nextPrimary,
          secondaryColor: nextSecondary,
        },
        create: {
          institutionId,
          displayName: nextDisplayName,
          logoUrl: nextLogoUrl,
          primaryColor: nextPrimary,
          secondaryColor: nextSecondary,
        },
      });
    }

    if (existingInst) {
      await tx.institution.update({
        where: { id: institutionId },
        data: {
          ...(input.displayName !== undefined ? { name: nextDisplayName } : {}),
          ...(input.logoUrl !== undefined ? { logoUrl: nextLogoUrl } : {}),
        },
      });
    }

    if (input.displayName !== undefined) {
      if (existingPlatformInst) {
        await tx.platformInstitution.update({
          where: { id: institutionId },
          data: { name: nextDisplayName },
        });
      }
    }

    if (input.themeConfig || input.primaryColor || input.secondaryColor) {
      const settingKey = `theme:${institutionId}`;
      const themeValue = JSON.parse(
        JSON.stringify(nextTheme)
      ) as Prisma.InputJsonValue;
      await tx.platformSetting.upsert({
        where: { key: settingKey },
        create: {
          key: settingKey,
          value: themeValue,
        },
        update: {
          value: themeValue,
        },
      });
    }
  });

  await invalidateAllPortalBrandingCaches(institutionId);
  return {
    institutionId,
    displayName: nextDisplayName,
    code: current.code,
    slug: current.slug,
    logoUrl: nextLogoUrl,
    primaryColor: nextPrimary,
    secondaryColor: nextSecondary,
    themeConfig: nextTheme,
  };
}

export async function resetInstitutionBrandingTheme(
  institutionId: string
): Promise<ResolvedInstitutionBranding> {
  const isUuid = UUID_REGEX.test(institutionId);
  const current = await resolveInstitutionBranding(institutionId);

  await db.$transaction(async (tx) => {
    const settingKey = `theme:${institutionId}`;
    await tx.$executeRaw`DELETE FROM "PlatformSetting" WHERE key = ${settingKey}`;

    if (isUuid) {
      await tx.institutionBranding.upsert({
        where: { institutionId },
        update: {
          primaryColor: DEFAULT_INSTITUTION_THEME.sidebarBackground,
          secondaryColor: DEFAULT_INSTITUTION_THEME.primaryButtonColor,
        },
        create: {
          institutionId,
          displayName: current.displayName,
          logoUrl: current.logoUrl,
          primaryColor: DEFAULT_INSTITUTION_THEME.sidebarBackground,
          secondaryColor: DEFAULT_INSTITUTION_THEME.primaryButtonColor,
        },
      });
    }
  });

  await invalidateAllPortalBrandingCaches(institutionId);
  return {
    institutionId,
    displayName: current.displayName,
    code: current.code,
    slug: current.slug,
    logoUrl: current.logoUrl,
    primaryColor: DEFAULT_INSTITUTION_THEME.sidebarBackground,
    secondaryColor: DEFAULT_INSTITUTION_THEME.primaryButtonColor,
    themeConfig: { ...DEFAULT_INSTITUTION_THEME },
  };
}

export async function uploadAndSaveInstitutionLogo(params: {
  institutionId: string;
  buffer: Buffer;
  filename?: string | null;
  mimeType?: string | null;
  storageClient?: BrandingStorageClient;
}): Promise<ResolvedInstitutionBranding> {
  const { institutionId, buffer, filename, mimeType } = params;
  if (mimeType && !ALLOWED_LOGO_MIME_TYPES.has(mimeType.toLowerCase())) {
    throw new BrandingValidationError(
      "Only PNG, JPEG, and WebP logo files are supported.",
      415
    );
  }
  validateBrandingLogoExtension(filename);
  const { ext, contentType } = validateBrandingLogoBuffer(buffer);
  validateBrandingLogoExtension(filename, ext);

  const storageClient: BrandingStorageClient =
    params.storageClient || (await import("@/lib/supabase/storage")).getSupabaseStorageClient();

  const previousBranding = await resolveInstitutionBranding(institutionId);
  const previousLogoUrl = previousBranding.logoUrl;

  const objectPath = `${institutionId}/branding/${crypto.randomUUID()}.${ext}`;

  const { error: uploadError } = await storageClient.storage
    .from(BRANDING_STORAGE_BUCKET)
    .upload(objectPath, buffer, {
      contentType,
      upsert: false,
    });

  if (uploadError) {
    throw new Error(
      `Logo upload failed: ${uploadError.message || "Storage provider error"}`
    );
  }

  let saved: ResolvedInstitutionBranding;
  try {
    const { data: publicUrlData } = storageClient.storage
      .from(BRANDING_STORAGE_BUCKET)
      .getPublicUrl(objectPath);

    const publicUrl = validateBrandingLogoUrl(publicUrlData?.publicUrl);
    if (!publicUrl) {
      throw new Error("Logo upload succeeded but storage did not return a valid public URL.");
    }

    saved = await saveInstitutionBranding({
      institutionId,
      logoUrl: publicUrl,
      currentBranding: previousBranding,
    });
  } catch (err) {
    await tryRemoveStorageObject(storageClient, objectPath, "orphaned-upload");
    throw err;
  }

  const previousObjectPath = extractBrandingStorageObjectPath(previousLogoUrl, institutionId);
  if (previousObjectPath && previousObjectPath !== objectPath) {
    await tryRemoveStorageObject(storageClient, previousObjectPath, "replaced-previous-logo");
  }

  return saved;
}

export async function deleteInstitutionLogo(params: {
  institutionId: string;
  storageClient?: BrandingStorageClient;
}): Promise<ResolvedInstitutionBranding> {
  const { institutionId } = params;
  const previousBranding = await resolveInstitutionBranding(institutionId);
  const saved = await saveInstitutionBranding({
    institutionId,
    logoUrl: null,
    currentBranding: previousBranding,
  });

  const previousObjectPath = extractBrandingStorageObjectPath(
    previousBranding.logoUrl,
    institutionId
  );
  if (previousObjectPath) {
    try {
      const storageClient: BrandingStorageClient =
        params.storageClient ||
        (await import("@/lib/supabase/storage")).getSupabaseStorageClient();
      await tryRemoveStorageObject(storageClient, previousObjectPath, "deleted-logo");
    } catch (err) {
      // The database is the source of truth. A storage outage must not restore
      // the removed logo or make the institution continue to display it.
      console.warn(
        `[Branding Storage] Logo reference cleared, but object cleanup failed for "${previousObjectPath}":`,
        err instanceof Error ? err.message : err
      );
    }
  }

  return saved;
}

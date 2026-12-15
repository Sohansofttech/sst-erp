import { randomUUID } from "node:crypto";
import db from "../db";
import {
  PaymentGatewayProvider,
  GatewayEnvironment,
  MaskedGatewayConfig,
  DecryptedGatewayConfig,
  PaymentPreferences,
  InstitutionUpiConfig,
  SaveGatewayConfigInput,
  RazorpayCredentials,
  CashfreeCredentials,
} from "@/types/payment-gateway";
import {
  encryptCredential,
  decryptCredential,
  maskCredential,
  generateWebhookToken,
} from "../security/encryption";
import { RazorpayAdapter } from "./payments/razorpay.adapter";
import { CashfreeAdapter } from "./payments/cashfree.adapter";
import { isValidUpiVpa } from "../fees/offline-collection";
import { recordAudit } from "./audit.service";
import { addBoundedSet, setBoundedMap } from "../cache/bounded-cache";

const MAX_PROCESSED_WEBHOOK_EVENTS = 5_000;
const MAX_GATEWAY_CACHE_ENTRIES = 500;
const MAX_WEBHOOK_TOKEN_ENTRIES = 1_000;

// In-memory cache for fast lookups and resilient offline/test fallback
const gatewayCache = new Map<string, Record<PaymentGatewayProvider, DecryptedGatewayConfig>>();
const preferencesCache = new Map<string, PaymentPreferences>();
const webhookTokenIndex = new Map<string, { institutionId: string; provider: PaymentGatewayProvider }>();
const processedWebhookEvents = new Set<string>();

const WEBHOOK_PROCESSING_LEASE_MS = 60 * 1000;

function getWebhookEventKey(eventId: string): string {
  return `webhook_event:${eventId}`;
}

function isProcessedWebhookValue(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (record.status === "PROCESSED") return true;
  // Backwards compatibility with legacy rows written before two-phase status tracking
  return record.status !== "PROCESSING" && Boolean(record.processedAt);
}

export type BeginWebhookEventResult =
  | { status: "CLAIMED"; claimToken: string }
  | { status: "DUPLICATE" }
  | { status: "IN_PROGRESS" };

export type CompleteWebhookEventResult =
  | { completed: true }
  | { completed: false; reason: "CLAIM_LOST" };

export type ReleaseWebhookEventResult = {
  released: boolean;
};

function getBaseWebhookUrl(token: string): string {
  const host = process.env.NEXTAUTH_URL || process.env.APP_URL || "https://erp.sohansoft.in";
  const cleanHost = host.replace(/\/+$/, "");
  return `${cleanHost}/api/webhooks/payments/${token}`;
}

function toMaskedConfig(config: DecryptedGatewayConfig): MaskedGatewayConfig {
  const isRazorpay = config.provider === "RAZORPAY";
  const creds = config.credentials as any;
  const keyId = isRazorpay ? creds.keyId : creds.appId;
  const keySecret = isRazorpay ? creds.keySecret : creds.secretKey;

  return {
    id: config.id,
    institutionId: config.institutionId,
    provider: config.provider,
    environment: config.environment,
    maskedKeyId: keyId ? maskCredential(keyId, 8, 4, false) : undefined,
    maskedSecret: keySecret ? maskCredential(keySecret, 0, 0, true) : undefined,
    hasCredentials: Boolean(keyId && keySecret),
    webhookUrl: getBaseWebhookUrl(config.webhookEndpointToken),
    webhookSecretMasked: config.webhookSecret ? maskCredential(config.webhookSecret, 0, 0, true) : undefined,
    hasWebhookSecret: Boolean(config.webhookSecret),
    connectionStatus: config.connectionStatus,
    webhookStatus: config.webhookStatus,
    isEnabled: config.isEnabled,
    isDefault: config.isDefault,
    lastVerifiedAt: config.lastVerifiedAt,
    lastError: config.lastError,
  };
}

function createDefaultDecryptedConfig(
  institutionId: string,
  provider: PaymentGatewayProvider
): DecryptedGatewayConfig {
  const defaultEnv: GatewayEnvironment = provider === "RAZORPAY" ? "TEST" : "SANDBOX";
  const token = generateWebhookToken(24);

  return {
    id: `${institutionId}_${provider.toLowerCase()}`,
    institutionId,
    provider,
    environment: defaultEnv,
    credentials: provider === "RAZORPAY" ? { keyId: "", keySecret: "" } : { appId: "", secretKey: "" },
    webhookEndpointToken: token,
    connectionStatus: "NOT_CONFIGURED",
    webhookStatus: "NOT_CONFIGURED",
    isEnabled: false,
    isDefault: false,
    lastVerifiedAt: null,
    lastError: null,
  };
}

/**
 * Loads the decrypted gateway configuration record for an institution.
 * Checks in-memory cache, then PlatformSetting table.
 */
async function loadStoredConfigs(
  institutionId: string
): Promise<Record<PaymentGatewayProvider, DecryptedGatewayConfig>> {
  if (gatewayCache.has(institutionId)) {
    return gatewayCache.get(institutionId)!;
  }

  const result: Record<PaymentGatewayProvider, DecryptedGatewayConfig> = {
    RAZORPAY: createDefaultDecryptedConfig(institutionId, "RAZORPAY"),
    CASHFREE: createDefaultDecryptedConfig(institutionId, "CASHFREE"),
  };

  try {
    const settingKey = `payment_gateways:${institutionId}`;
    const row: any = await db.platformSetting.findUnique({
      where: { key: settingKey },
    });

    if (row?.value) {
      const stored = typeof row.value === "string" ? JSON.parse(row.value) : row.value;

      if (stored.RAZORPAY) {
        const raw = stored.RAZORPAY;
        let creds: any = { keyId: "", keySecret: "" };
        if (raw.encryptedCredentials) {
          try {
            creds = JSON.parse(decryptCredential(raw.encryptedCredentials));
          } catch {}
        }
        let webhookSecret = "";
        if (raw.encryptedWebhookSecret) {
          try {
            webhookSecret = decryptCredential(raw.encryptedWebhookSecret);
          } catch {}
        }

        result.RAZORPAY = {
          ...result.RAZORPAY,
          ...raw,
          credentials: creds,
          webhookSecret: webhookSecret || undefined,
        };
      }

      if (stored.CASHFREE) {
        const raw = stored.CASHFREE;
        let creds: any = { appId: "", secretKey: "" };
        if (raw.encryptedCredentials) {
          try {
            creds = JSON.parse(decryptCredential(raw.encryptedCredentials));
          } catch {}
        }
        let webhookSecret = "";
        if (raw.encryptedWebhookSecret) {
          try {
            webhookSecret = decryptCredential(raw.encryptedWebhookSecret);
          } catch {}
        }

        result.CASHFREE = {
          ...result.CASHFREE,
          ...raw,
          credentials: creds,
          webhookSecret: webhookSecret || undefined,
        };
      }
    }
  } catch (err) {
    // If table read fails in sandbox/test, proceed with default configs
  }

  // Populate cache and webhook index
  setBoundedMap(gatewayCache, institutionId, result, MAX_GATEWAY_CACHE_ENTRIES);
  if (result.RAZORPAY.webhookEndpointToken) {
    setBoundedMap(webhookTokenIndex, result.RAZORPAY.webhookEndpointToken, { institutionId, provider: "RAZORPAY" }, MAX_WEBHOOK_TOKEN_ENTRIES);
  }
  if (result.CASHFREE.webhookEndpointToken) {
    setBoundedMap(webhookTokenIndex, result.CASHFREE.webhookEndpointToken, { institutionId, provider: "CASHFREE" }, MAX_WEBHOOK_TOKEN_ENTRIES);
  }

  return result;
}

/**
 * Persists updated gateway configs back to PlatformSetting & cache.
 */
async function persistConfigs(
  institutionId: string,
  configs: Record<PaymentGatewayProvider, DecryptedGatewayConfig>
) {
  setBoundedMap(gatewayCache, institutionId, configs, MAX_GATEWAY_CACHE_ENTRIES);

  // Update webhook token index
  if (configs.RAZORPAY.webhookEndpointToken) {
    setBoundedMap(webhookTokenIndex, configs.RAZORPAY.webhookEndpointToken, { institutionId, provider: "RAZORPAY" }, MAX_WEBHOOK_TOKEN_ENTRIES);
  }
  if (configs.CASHFREE.webhookEndpointToken) {
    setBoundedMap(webhookTokenIndex, configs.CASHFREE.webhookEndpointToken, { institutionId, provider: "CASHFREE" }, MAX_WEBHOOK_TOKEN_ENTRIES);
  }

  // Prepare encrypted record for storage
  const serialized = {
    RAZORPAY: {
      id: configs.RAZORPAY.id,
      institutionId: configs.RAZORPAY.institutionId,
      provider: configs.RAZORPAY.provider,
      environment: configs.RAZORPAY.environment,
      encryptedCredentials: encryptCredential(JSON.stringify(configs.RAZORPAY.credentials)),
      encryptedWebhookSecret: configs.RAZORPAY.webhookSecret ? encryptCredential(configs.RAZORPAY.webhookSecret) : null,
      webhookEndpointToken: configs.RAZORPAY.webhookEndpointToken,
      connectionStatus: configs.RAZORPAY.connectionStatus,
      webhookStatus: configs.RAZORPAY.webhookStatus,
      isEnabled: configs.RAZORPAY.isEnabled,
      isDefault: configs.RAZORPAY.isDefault,
      lastVerifiedAt: configs.RAZORPAY.lastVerifiedAt,
      lastError: configs.RAZORPAY.lastError,
    },
    CASHFREE: {
      id: configs.CASHFREE.id,
      institutionId: configs.CASHFREE.institutionId,
      provider: configs.CASHFREE.provider,
      environment: configs.CASHFREE.environment,
      encryptedCredentials: encryptCredential(JSON.stringify(configs.CASHFREE.credentials)),
      encryptedWebhookSecret: configs.CASHFREE.webhookSecret ? encryptCredential(configs.CASHFREE.webhookSecret) : null,
      webhookEndpointToken: configs.CASHFREE.webhookEndpointToken,
      connectionStatus: configs.CASHFREE.connectionStatus,
      webhookStatus: configs.CASHFREE.webhookStatus,
      isEnabled: configs.CASHFREE.isEnabled,
      isDefault: configs.CASHFREE.isDefault,
      lastVerifiedAt: configs.CASHFREE.lastVerifiedAt,
      lastError: configs.CASHFREE.lastError,
    },
  };

  try {
    const settingKey = `payment_gateways:${institutionId}`;
    await db.platformSetting.upsert({
      where: { key: settingKey },
      create: {
        key: settingKey,
        value: serialized as any,
        description: `Payment gateway credentials for institution ${institutionId}`,
      },
      update: {
        value: serialized as any,
        updatedAt: new Date(),
      },
    });

    // Also store token mappings in DB for multi-instance webhook routing
    await db.platformSetting.upsert({
      where: { key: `webhook_token:${configs.RAZORPAY.webhookEndpointToken}` },
      create: {
        key: `webhook_token:${configs.RAZORPAY.webhookEndpointToken}`,
        value: { institutionId, provider: "RAZORPAY" } as any,
      },
      update: {
        value: { institutionId, provider: "RAZORPAY" } as any,
      },
    });

    await db.platformSetting.upsert({
      where: { key: `webhook_token:${configs.CASHFREE.webhookEndpointToken}` },
      create: {
        key: `webhook_token:${configs.CASHFREE.webhookEndpointToken}`,
        value: { institutionId, provider: "CASHFREE" } as any,
      },
      update: {
        value: { institutionId, provider: "CASHFREE" } as any,
      },
    });
  } catch (err) {
    // If DB writes fail in test mode, in-memory cache preserves data
  }
}

export class PaymentGatewayService {
  /**
   * Retrieves all masked payment gateway configs for an institution (for UI display).
   */
  static async getInstitutionGateways(institutionId: string): Promise<MaskedGatewayConfig[]> {
    const configs = await loadStoredConfigs(institutionId);
    return [
      toMaskedConfig(configs.RAZORPAY),
      toMaskedConfig(configs.CASHFREE),
    ];
  }

  /**
   * Retrieves a single masked gateway configuration.
   */
  static async getInstitutionGateway(
    institutionId: string,
    provider: PaymentGatewayProvider
  ): Promise<MaskedGatewayConfig> {
    const configs = await loadStoredConfigs(institutionId);
    return toMaskedConfig(configs[provider]);
  }

  /**
   * Retrieves decrypted credentials for internal processing (never send to client).
   */
  static async getDecryptedGateway(
    institutionId: string,
    provider: PaymentGatewayProvider
  ): Promise<DecryptedGatewayConfig> {
    const configs = await loadStoredConfigs(institutionId);
    return configs[provider];
  }

  /**
   * Retrieves the active default payment gateway for student fee collection.
   */
  static async getDecryptedDefaultGateway(
    institutionId: string
  ): Promise<DecryptedGatewayConfig | null> {
    const prefs = await this.getPaymentPreferences(institutionId);
    if (!prefs.onlinePaymentsEnabled || !prefs.defaultGateway) {
      return null;
    }

    const configs = await loadStoredConfigs(institutionId);
    const defaultGateway = configs[prefs.defaultGateway];
    if (defaultGateway.isEnabled && defaultGateway.connectionStatus === "CONNECTED") {
      return defaultGateway;
    }

    // Fallback: check if the other gateway is connected and enabled
    const fallbackProvider: PaymentGatewayProvider =
      prefs.defaultGateway === "RAZORPAY" ? "CASHFREE" : "RAZORPAY";
    const fallback = configs[fallbackProvider];
    if (fallback.isEnabled && fallback.connectionStatus === "CONNECTED") {
      return fallback;
    }

    return null;
  }

  /**
   * Saves or updates gateway configuration and credentials.
   */
  static async saveGatewayConfig(
    institutionId: string,
    input: SaveGatewayConfigInput,
    actorUserId?: string
  ): Promise<MaskedGatewayConfig> {
    const configs = await loadStoredConfigs(institutionId);
    const current = configs[input.provider];

    // Determine credentials to store
    let newCredentials = current.credentials;
    if (input.keyId && input.keySecret) {
      if (input.provider === "RAZORPAY") {
        newCredentials = {
          keyId: input.keyId.trim(),
          keySecret: input.keySecret.trim(),
        } as RazorpayCredentials;
      } else {
        newCredentials = {
          appId: input.keyId.trim(),
          secretKey: input.keySecret.trim(),
        } as CashfreeCredentials;
      }
    }

    const newEnvironment = input.environment || current.environment;
    const newWebhookSecret = input.webhookSecret?.trim() || current.webhookSecret;
    const isEnabled = input.isEnabled !== undefined ? input.isEnabled : current.isEnabled;
    const isDefault = input.isDefault !== undefined ? input.isDefault : current.isDefault;

    // If making this gateway the default, unset default on the other
    if (isDefault) {
      const otherProvider: PaymentGatewayProvider =
        input.provider === "RAZORPAY" ? "CASHFREE" : "RAZORPAY";
      configs[otherProvider].isDefault = false;
      await this.savePaymentPreferences(institutionId, { defaultGateway: input.provider });
    }

    configs[input.provider] = {
      ...current,
      environment: newEnvironment,
      credentials: newCredentials,
      webhookSecret: newWebhookSecret,
      webhookStatus: newWebhookSecret ? "ACTIVE" : "NOT_CONFIGURED",
      isEnabled,
      isDefault,
      // If credentials were provided or changed, mark connection status
      connectionStatus: current.connectionStatus === "NOT_CONFIGURED" && input.keyId ? "CONNECTED" : current.connectionStatus,
      lastError: null,
    };

    await persistConfigs(institutionId, configs);

    await recordAudit({
      institutionId,
      entityId: institutionId,
      entityType: "PAYMENT_GATEWAY",
      actorUserId: actorUserId || "system",
      action: "PAYMENT_GATEWAY_CONFIG_UPDATED",
      metadata: {
        provider: input.provider,
        environment: newEnvironment,
        isEnabled,
        isDefault,
      },
    }).catch(() => {});

    return toMaskedConfig(configs[input.provider]);
  }

  /**
   * Tests connection with provider API using saved or passed credentials.
   */
  static async testGatewayConnection(
    institutionId: string,
    provider: PaymentGatewayProvider,
    overrideCredentials?: { keyId?: string; keySecret?: string; environment?: GatewayEnvironment },
    actorUserId?: string
  ): Promise<{ success: boolean; message: string; lastVerifiedAt?: string }> {
    const configs = await loadStoredConfigs(institutionId);
    const config = configs[provider];

    let keyId = "";
    let keySecret = "";
    let environment = overrideCredentials?.environment || config.environment;

    if (overrideCredentials?.keyId && overrideCredentials?.keySecret) {
      keyId = overrideCredentials.keyId.trim();
      keySecret = overrideCredentials.keySecret.trim();
    } else {
      const creds = config.credentials as any;
      keyId = provider === "RAZORPAY" ? creds.keyId : creds.appId;
      keySecret = provider === "RAZORPAY" ? creds.keySecret : creds.secretKey;
    }

    if (!keyId || !keySecret) {
      return {
        success: false,
        message: "No credentials configured to test. Please enter credentials first.",
      };
    }

    let verificationResult: { success: boolean; message: string };

    if (provider === "RAZORPAY") {
      verificationResult = await RazorpayAdapter.verifyConnection(keyId, keySecret);
    } else {
      verificationResult = await CashfreeAdapter.verifyConnection(keyId, keySecret, environment);
    }

    const now = new Date().toISOString();
    if (verificationResult.success) {
      configs[provider].connectionStatus = "CONNECTED";
      configs[provider].lastVerifiedAt = now;
      configs[provider].lastError = null;
    } else {
      configs[provider].connectionStatus = "FAILED";
      configs[provider].lastError = verificationResult.message;
    }

    await persistConfigs(institutionId, configs);

    await recordAudit({
      institutionId,
      entityId: institutionId,
      entityType: "PAYMENT_GATEWAY",
      actorUserId: actorUserId || "system",
      action: "PAYMENT_GATEWAY_CONNECTION_TESTED",
      metadata: {
        provider,
        success: verificationResult.success,
        message: verificationResult.message,
      },
    }).catch(() => {});

    return {
      success: verificationResult.success,
      message: verificationResult.message,
      lastVerifiedAt: verificationResult.success ? now : undefined,
    };
  }

  /**
   * Safely disconnects / disables a gateway configuration.
   */
  static async disconnectGateway(
    institutionId: string,
    provider: PaymentGatewayProvider,
    actorUserId?: string
  ): Promise<{ success: boolean; message: string }> {
    const configs = await loadStoredConfigs(institutionId);
    const current = configs[provider];

    configs[provider] = {
      ...current,
      credentials: provider === "RAZORPAY" ? { keyId: "", keySecret: "" } : { appId: "", secretKey: "" },
      webhookSecret: undefined,
      connectionStatus: "NOT_CONFIGURED",
      webhookStatus: "NOT_CONFIGURED",
      isEnabled: false,
      isDefault: false,
      lastVerifiedAt: null,
      lastError: null,
    };

    // If this was default gateway, update preferences
    const prefs = await this.getPaymentPreferences(institutionId);
    if (prefs.defaultGateway === provider) {
      const otherProvider: PaymentGatewayProvider =
        provider === "RAZORPAY" ? "CASHFREE" : "RAZORPAY";
      const otherConfig = configs[otherProvider];
      const newDefault = otherConfig.isEnabled && otherConfig.connectionStatus === "CONNECTED"
        ? otherProvider
        : null;
      await this.savePaymentPreferences(institutionId, { defaultGateway: newDefault });
    }

    await persistConfigs(institutionId, configs);

    await recordAudit({
      institutionId,
      entityId: institutionId,
      entityType: "PAYMENT_GATEWAY",
      actorUserId: actorUserId || "system",
      action: "PAYMENT_GATEWAY_DISCONNECTED",
      metadata: { provider },
    }).catch(() => {});

    return {
      success: true,
      message: `${provider === "RAZORPAY" ? "Razorpay" : "Cashfree"} configuration has been removed.`,
    };
  }

  /**
   * Retrieves institutional payment preferences.
   */
  static async getPaymentPreferences(institutionId: string): Promise<PaymentPreferences> {
    if (preferencesCache.has(institutionId)) {
      return preferencesCache.get(institutionId)!;
    }

    let prefs: PaymentPreferences = {
      onlinePaymentsEnabled: true,
      defaultGateway: null,
    };

    try {
      const row: any = await db.platformSetting.findUnique({
        where: { key: `payment_preferences:${institutionId}` },
      });
      if (row?.value) {
        prefs = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
      }
    } catch {}

    setBoundedMap(preferencesCache, institutionId, prefs, MAX_GATEWAY_CACHE_ENTRIES);
    return prefs;
  }

  /**
   * Updates payment preferences (toggle online payments, default gateway).
   */
  static async savePaymentPreferences(
    institutionId: string,
    updates: Partial<PaymentPreferences>
  ): Promise<PaymentPreferences> {
    const current = await this.getPaymentPreferences(institutionId);
    const updated: PaymentPreferences = {
      ...current,
      ...updates,
    };

    setBoundedMap(preferencesCache, institutionId, updated, MAX_GATEWAY_CACHE_ENTRIES);

    try {
      await db.platformSetting.upsert({
        where: { key: `payment_preferences:${institutionId}` },
        create: {
          key: `payment_preferences:${institutionId}`,
          value: updated as any,
          description: `Online payment preferences for institution ${institutionId}`,
        },
        update: {
          value: updated as any,
          updatedAt: new Date(),
        },
      });
    } catch {}

    return updated;
  }

  /**
   * Retrieves institution-level offline UPI QR configuration (never hardcoded).
   */
  static async getInstitutionUpiConfig(institutionId: string): Promise<InstitutionUpiConfig> {
    const defaultConfig: InstitutionUpiConfig = {
      upiId: null,
      displayName: null,
      isEnabled: false,
    };
    try {
      const row: any = await db.platformSetting.findUnique({
        where: { key: `upi_config:${institutionId}` },
      });
      if (row?.value) {
        const parsed = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
        return {
          upiId: typeof parsed?.upiId === "string" && parsed.upiId.trim() ? parsed.upiId.trim() : null,
          displayName: typeof parsed?.displayName === "string" && parsed.displayName.trim() ? parsed.displayName.trim() : null,
          isEnabled: Boolean(parsed?.isEnabled && parsed?.upiId),
        };
      }
    } catch {}
    return defaultConfig;
  }

  /**
   * Saves institution-level offline UPI QR configuration with VPA validation and audit trail.
   */
  static async saveInstitutionUpiConfig(
    institutionId: string,
    input: { upiId?: string | null; displayName?: string | null; isEnabled?: boolean },
    actorUserId?: string
  ): Promise<InstitutionUpiConfig> {
    const current = await this.getInstitutionUpiConfig(institutionId);
    const nextUpiId =
      input.upiId !== undefined ? (input.upiId ? input.upiId.trim() : null) : current.upiId;
    const nextDisplayName =
      input.displayName !== undefined
        ? (input.displayName ? input.displayName.trim() : null)
        : current.displayName;
    const nextEnabled =
      input.isEnabled !== undefined ? Boolean(input.isEnabled) : current.isEnabled;

    if (nextEnabled && !isValidUpiVpa(nextUpiId)) {
      throw new Error("A valid institution UPI ID (e.g. account@bank) is required to enable UPI collection.");
    }
    if (nextUpiId && !isValidUpiVpa(nextUpiId)) {
      throw new Error("Invalid UPI ID format. Expected format like merchant@bank.");
    }

    const updated: InstitutionUpiConfig = {
      upiId: nextUpiId,
      displayName: nextDisplayName,
      isEnabled: Boolean(nextEnabled && nextUpiId),
    };

    await db.platformSetting.upsert({
      where: { key: `upi_config:${institutionId}` },
      create: {
        key: `upi_config:${institutionId}`,
        value: updated as any,
        description: `Offline UPI QR config for institution ${institutionId}`,
      },
      update: {
        value: updated as any,
        updatedAt: new Date(),
      },
    });

    try {
      await db.auditLog.create({
        data: {
          institutionId,
          userId: actorUserId || "admin",
          action: "INSTITUTION_UPI_CONFIG_UPDATED",
          entityType: "PAYMENT_SETTINGS",
          entityId: institutionId,
          newValuesJson: JSON.stringify({
            upiIdConfigured: Boolean(updated.upiId),
            isEnabled: updated.isEnabled,
          }),
        },
      });
    } catch {}

    return updated;
  }

  /**
   * Resolves institution and decrypted gateway config from an unpredictable webhook token.
   */
  static async resolveGatewayByWebhookToken(
    token: string
  ): Promise<{ institutionId: string; provider: PaymentGatewayProvider; config: DecryptedGatewayConfig } | null> {
    if (!token?.trim()) return null;

    // Check in-memory index
    let mapping = webhookTokenIndex.get(token);

    if (!mapping) {
      try {
        const row: any = await db.platformSetting.findUnique({
          where: { key: `webhook_token:${token}` },
        });
        if (row?.value) {
          mapping = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
        }
      } catch {}
    }

    if (!mapping) return null;

    const configs = await loadStoredConfigs(mapping.institutionId);
    const config = configs[mapping.provider];
    if (config.webhookEndpointToken !== token) return null;

    return {
      institutionId: mapping.institutionId,
      provider: mapping.provider,
      config,
    };
  }

  /**
   * Claims a webhook event atomically in PostgreSQL without permanently consuming its
   * event ID until completion. Uses INSERT ... ON CONFLICT DO UPDATE with lease expiry
   * fencing so concurrent workers and expired-lease reclaims cannot both acquire CLAIMED.
   */
  static async beginWebhookEvent(
    eventId: string,
    institutionId: string,
    provider: string,
    options?: { requirePersistence?: boolean; leaseMs?: number; now?: Date }
  ): Promise<BeginWebhookEventResult> {
    const normalizedEventId = eventId?.trim();
    if (!normalizedEventId) {
      throw new Error("Webhook event identifier is required for idempotency.");
    }

    if (processedWebhookEvents.has(normalizedEventId)) {
      return { status: "DUPLICATE" };
    }

    const leaseSeconds = Math.max(1, (options?.leaseMs ?? WEBHOOK_PROCESSING_LEASE_MS) / 1000);
    const nowIso = options?.now ? options.now.toISOString() : null;
    const claimToken = randomUUID();
    const key = getWebhookEventKey(normalizedEventId);
    const description = `Processing webhook event ${normalizedEventId}`;

    try {
      const claimedRows = await db.$queryRaw<Array<{ key: string; value: unknown }>>`
        INSERT INTO "PlatformSetting" ("key", "value", "description", "updatedAt")
        VALUES (
          ${key},
          jsonb_build_object(
            'status', 'PROCESSING',
            'eventId', ${normalizedEventId}::text,
            'institutionId', ${institutionId}::text,
            'provider', ${provider}::text,
            'claimToken', ${claimToken}::text,
            'startedAt', to_char(COALESCE(${nowIso}::timestamptz, NOW()) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'leaseExpiresAt', to_char((COALESCE(${nowIso}::timestamptz, NOW()) + (${leaseSeconds}::double precision * interval '1 second')) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          ),
          ${description},
          COALESCE(${nowIso}::timestamptz, NOW())
        )
        ON CONFLICT ("key") DO UPDATE
        SET
          "value" = EXCLUDED."value",
          "description" = EXCLUDED."description",
          "updatedAt" = EXCLUDED."updatedAt"
        WHERE
          "PlatformSetting"."value"->>'eventId' = EXCLUDED."value"->>'eventId'
          AND "PlatformSetting"."value"->>'institutionId' = EXCLUDED."value"->>'institutionId'
          AND "PlatformSetting"."value"->>'provider' = EXCLUDED."value"->>'provider'
          AND (
            COALESCE("PlatformSetting"."value"->>'status', '') = 'FAILED'
            OR (
              COALESCE("PlatformSetting"."value"->>'status', '') = 'PROCESSING'
              AND NULLIF("PlatformSetting"."value"->>'leaseExpiresAt', '') IS NOT NULL
              AND ("PlatformSetting"."value"->>'leaseExpiresAt')::timestamptz <= COALESCE(${nowIso}::timestamptz, NOW())
            )
          )
        RETURNING "key", "value"
      `;

      const claimedRow = Array.isArray(claimedRows) ? claimedRows[0] : undefined;
      const persistedToken =
        claimedRow?.value && typeof claimedRow.value === "object"
          ? (claimedRow.value as Record<string, unknown>).claimToken
          : undefined;
      if (claimedRow && persistedToken === claimToken) {
        return { status: "CLAIMED", claimToken };
      }

      const existingRows = await db.$queryRaw<Array<{ value: unknown }>>`
        SELECT "value" FROM "PlatformSetting" WHERE "key" = ${key} LIMIT 1
      `;
      const existing = Array.isArray(existingRows) ? existingRows[0] : undefined;
      if (existing && isProcessedWebhookValue(existing.value)) {
        addBoundedSet(processedWebhookEvents, normalizedEventId, MAX_PROCESSED_WEBHOOK_EVENTS);
        return { status: "DUPLICATE" };
      }
      return { status: "IN_PROGRESS" };
    } catch (error: any) {
      if (options?.requirePersistence !== false) {
        throw error;
      }
      return { status: "CLAIMED", claimToken };
    }
  }

  /**
   * Atomically transitions an active PROCESSING claim to PROCESSED only when key,
   * PROCESSING status, claimToken, and unexpired lease all match in PostgreSQL.
   * Never recreates a missing/lost claim and never overwrites another worker's claim.
   */
  static async completeWebhookEvent(
    eventId: string,
    institutionId: string,
    provider: string,
    claimToken?: string,
    options?: { requirePersistence?: boolean; now?: Date }
  ): Promise<CompleteWebhookEventResult> {
    const normalizedEventId = eventId?.trim();
    if (!normalizedEventId) {
      throw new Error("Webhook event identifier is required for idempotency.");
    }

    const normalizedClaimToken = claimToken?.trim();
    if (!normalizedClaimToken) {
      return { completed: false, reason: "CLAIM_LOST" };
    }

    const key = getWebhookEventKey(normalizedEventId);
    const description = `Processed webhook event ${normalizedEventId}`;
    const nowIso = options?.now ? options.now.toISOString() : null;

    try {
      const updatedRows = await db.$queryRaw<Array<{ key: string }>>`
        UPDATE "PlatformSetting"
        SET
          "value" = jsonb_build_object(
            'status', 'PROCESSED',
            'eventId', ${normalizedEventId}::text,
            'institutionId', ${institutionId}::text,
            'provider', ${provider}::text,
            'claimToken', ${normalizedClaimToken}::text,
            'processedAt', to_char(COALESCE(${nowIso}::timestamptz, NOW()) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          ),
          "description" = ${description},
          "updatedAt" = COALESCE(${nowIso}::timestamptz, NOW())
        WHERE "key" = ${key}
          AND COALESCE("value"->>'status', '') = 'PROCESSING'
          AND "value"->>'claimToken' = ${normalizedClaimToken}
          AND (
            NULLIF("value"->>'leaseExpiresAt', '') IS NULL
            OR ("value"->>'leaseExpiresAt')::timestamptz > COALESCE(${nowIso}::timestamptz, NOW())
          )
        RETURNING "key"
      `;

      if (Array.isArray(updatedRows) && updatedRows.length === 1) {
        addBoundedSet(processedWebhookEvents, normalizedEventId, MAX_PROCESSED_WEBHOOK_EVENTS);
        return { completed: true };
      }

      return { completed: false, reason: "CLAIM_LOST" };
    } catch (error: any) {
      if (options?.requirePersistence !== false) {
        throw error;
      }
      addBoundedSet(processedWebhookEvents, normalizedEventId, MAX_PROCESSED_WEBHOOK_EVENTS);
      return { completed: true };
    }
  }

  /**
   * Atomically deletes an active PROCESSING lease only when key, PROCESSING status,
   * claimToken, and unexpired lease all match in PostgreSQL so a stale worker never
   * releases a newer worker's reclaimed lease.
   */
  static async releaseWebhookEvent(
    eventId: string,
    claimToken?: string,
    options?: { now?: Date; failureCode?: string }
  ): Promise<ReleaseWebhookEventResult> {
    const normalizedEventId = eventId?.trim();
    const normalizedClaimToken = claimToken?.trim();
    if (!normalizedEventId || !normalizedClaimToken) {
      return { released: false };
    }

    const key = getWebhookEventKey(normalizedEventId);
    const nowIso = options?.now ? options.now.toISOString() : null;
    const failureCode = options?.failureCode && /^[A-Z0-9_]{1,64}$/.test(options.failureCode)
      ? options.failureCode
      : "PROCESSING_FAILED";

    try {
      const failedRows = await db.$queryRaw<Array<{ key: string }>>`
        UPDATE "PlatformSetting"
        SET
          "value" = ("value" - 'claimToken' - 'leaseExpiresAt') || jsonb_build_object(
            'status', 'FAILED',
            'failureCode', ${failureCode}::text,
            'failedAt', to_char(COALESCE(${nowIso}::timestamptz, NOW()) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          ),
          "description" = ${`Failed webhook event ${normalizedEventId}`},
          "updatedAt" = COALESCE(${nowIso}::timestamptz, NOW())
        WHERE "key" = ${key}
          AND COALESCE("value"->>'status', '') = 'PROCESSING'
          AND "value"->>'claimToken' = ${normalizedClaimToken}
          AND (
            NULLIF("value"->>'leaseExpiresAt', '') IS NULL
            OR ("value"->>'leaseExpiresAt')::timestamptz > COALESCE(${nowIso}::timestamptz, NOW())
          )
        RETURNING "key"
      `;

      return { released: Array.isArray(failedRows) && failedRows.length === 1 };
    } catch {
      // Best-effort cleanup; expired leases can still be reclaimed atomically via DB NOW()
      return { released: false };
    }
  }

  /**
   * Enforces webhook idempotency by tracking processed event IDs.
   * Returns true if newly recorded, false if previously processed (duplicate).
   * When requirePersistence is true, database failures throw instead of falling back to memory.
   */
  static async recordWebhookEvent(
    eventId: string,
    institutionId: string,
    provider: string,
    options?: { requirePersistence?: boolean }
  ): Promise<boolean> {
    const normalizedEventId = eventId?.trim();
    if (!normalizedEventId) {
      throw new Error("Webhook event identifier is required for idempotency.");
    }

    if (processedWebhookEvents.has(normalizedEventId)) {
      return false; // Duplicate
    }

    try {
      const key = getWebhookEventKey(normalizedEventId);
      const existing: any = await db.platformSetting.findUnique({
        where: { key },
      });

      if (existing) {
        addBoundedSet(processedWebhookEvents, normalizedEventId, MAX_PROCESSED_WEBHOOK_EVENTS);
        return false;
      }

      await db.platformSetting.create({
        data: {
          key,
          value: {
            status: "PROCESSED",
            eventId: normalizedEventId,
            institutionId,
            provider,
            processedAt: new Date().toISOString(),
          } as any,
          description: `Processed webhook event ${normalizedEventId}`,
        },
      });

      addBoundedSet(processedWebhookEvents, normalizedEventId, MAX_PROCESSED_WEBHOOK_EVENTS);
      return true;
    } catch (error: any) {
      if (error?.code === "P2002") {
        addBoundedSet(processedWebhookEvents, normalizedEventId, MAX_PROCESSED_WEBHOOK_EVENTS);
        return false;
      }
      if (options?.requirePersistence) {
        throw error;
      }
      addBoundedSet(processedWebhookEvents, normalizedEventId, MAX_PROCESSED_WEBHOOK_EVENTS);
      return true;
    }
  }
}

const MIN_SECRET_LENGTH = 32;

const KNOWN_WEAK_PATTERNS = [
  "replace-with",
  "default_jwt_secret",
  "supersecret",
  "change-me",
  "secret123",
  "1234567890",
  "your-secret",
  "mysecret",
  "dev-secret",
  "test-secret",
  "placeholder",
  "development",
  "password",
];

/**
 * Calculates the Shannon entropy of a string (in bits per character).
 */
export function calculateShannonEntropy(str: string): number {
  if (!str) return 0;
  const freq: Record<string, number> = {};
  for (const c of str) {
    freq[c] = (freq[c] || 0) + 1;
  }
  let entropy = 0;
  const len = str.length;
  for (const c in freq) {
    const p = freq[c] / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

/**
 * Evaluates whether a candidate JWT secret is weak or lacks sufficient entropy.
 * Never includes or logs the actual secret.
 */
export function isWeakJwtSecret(secret?: string | null): { weak: boolean; reason?: string } {
  if (!secret || typeof secret !== "string") {
    return {
      weak: true,
      reason: "JWT_SECRET is missing or empty.",
    };
  }

  const trimmed = secret.trim();

  if (trimmed.length < MIN_SECRET_LENGTH) {
    return {
      weak: true,
      reason: `JWT_SECRET must be at least ${MIN_SECRET_LENGTH} characters (received length: ${trimmed.length}).`,
    };
  }

  const lower = trimmed.toLowerCase();
  for (const pattern of KNOWN_WEAK_PATTERNS) {
    if (lower.includes(pattern)) {
      return {
        weak: true,
        reason: `JWT_SECRET contains an insecure, predictable, or placeholder pattern ("${pattern}").`,
      };
    }
  }

  const uniqueChars = new Set(trimmed).size;
  if (uniqueChars < 8) {
    return {
      weak: true,
      reason: `JWT_SECRET lacks character diversity (only ${uniqueChars} unique characters found; minimum required: 8).`,
    };
  }

  const entropy = calculateShannonEntropy(trimmed);
  // Random base64 string of length 32+ typically exhibits entropy > 4.0;
  // Threshold 2.8 safely rejects repeating or overly uniform sequences while accommodating valid passphrases.
  if (entropy < 2.8) {
    return {
      weak: true,
      reason: `JWT_SECRET lacks cryptographic entropy (${entropy.toFixed(2)} bits/char; minimum required: 2.80).`,
    };
  }

  return { weak: false };
}

/**
 * Validates the runtime JWT_SECRET environment variable, failing fast if weak or missing.
 * Never prints or leaks the secret value in error messages or logs.
 */
export function validateJwtSecret(secret?: string | null): string {
  const check = isWeakJwtSecret(secret);
  if (check.weak) {
    const errorMsg = `[JWT_SECRET_VALIDATION_ERROR] ${check.reason} A cryptographically secure secret is required. Generate one using: openssl rand -base64 48`;
    throw new Error(errorMsg);
  }
  return secret!.trim();
}

let cachedSecret: string | null = null;
let cachedKey: Uint8Array | null = null;

/**
 * Clears the in-memory cached JWT signing key.
 * Used when testing environment variable changes or key rotations.
 */
export function clearCachedJwtKey(): void {
  cachedSecret = null;
  cachedKey = null;
}

/**
 * Retrieves the cryptographically verified JWT signing/verification key.
 * Validates length, absence of placeholders, and Shannon entropy.
 * Caches the key in memory to eliminate repeated TextEncoder allocations across requests.
 */
export function getAuthJwtKey(): Uint8Array {
  const secret = process.env.JWT_SECRET?.trim();
  if (cachedKey && cachedSecret === secret) {
    return cachedKey;
  }

  const validSecret = validateJwtSecret(secret);
  cachedSecret = secret || null;
  cachedKey = new TextEncoder().encode(validSecret);
  return cachedKey;
}

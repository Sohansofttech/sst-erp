/**
 * Redacts database credentials, passwords, and sensitive keys from log messages.
 */
export function redactDatabaseSecrets(text: string | null | undefined): string {
  if (!text) return "";
  return String(text)
    // Redact password in postgresql://user:password@host
    .replace(/(postgres(?:ql)?:\/\/[^:]+:)[^@]+(@)/gi, "$1***$2")
    // Redact password parameter in connection strings
    .replace(/(password=)[^&;\s]+/gi, "$1***")
    // Redact apiKey / token / secret
    .replace(/(apiKey|token|secret)=[^&;\s]+/gi, "$1=***");
}

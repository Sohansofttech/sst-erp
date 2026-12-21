export function requireLegacyEnumValue<T extends string>(
  field: string,
  value: string,
  allowedValues: readonly T[],
  makeError: (message: string) => Error,
): T {
  if (!allowedValues.includes(value as T)) {
    throw makeError(`Cannot link institution: unsupported institution ${field} "${value}". The stored value was preserved.`);
  }
  return value as T;
}

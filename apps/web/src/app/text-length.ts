// nexxo-fp: 93608dfc
// PostgreSQL varchar limits count Unicode code points, not UTF-16 units.
export function validLabel(value: string, limit: number) {
  return (
    !!value.trim() &&
    !value.includes('\0') &&
    !/\p{Cs}/u.test(value) &&
    Array.from(value).length <= limit
  );
}

// Preserve class-validator's password length semantics, including presentation selectors.
export function passwordLength(value: string) {
  return Array.from(value.replace(/([^\uFE0E\uFE0F])[\uFE0E\uFE0F]/gu, '$1')).length;
}

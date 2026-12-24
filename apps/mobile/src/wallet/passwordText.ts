/**
 * Password/PIN text normalization, identical on web and mobile.
 *
 * The same PIN typed on an Arabic keyboard can arrive as Arabic-Indic
 * digits (٠١٢٣٤٥٦٧٨٩) or Eastern Arabic digits (۰۱۲۳۴۵۶۷۸۹) instead of
 * ASCII 0-9, and phone keyboards/autofill can add a stray leading or
 * trailing space. Byte-for-byte those are different passwords, so a
 * user entering "the same PIN" was told it was wrong. New passwords
 * are stored/encrypted in the normalized form; verification/decrypt
 * also try the raw forms so backups encrypted before this fix (with
 * Arabic digits or a stray space) still open with the same PIN.
 */
export function normalizePasswordText(password: string): string {
  return password
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** Distinct forms to try when checking a password, normalized first. */
export function passwordVariants(password: string): string[] {
  return [...new Set([
    normalizePasswordText(password),
    password,
    password.trim(),
  ])].filter((p) => p.length > 0);
}

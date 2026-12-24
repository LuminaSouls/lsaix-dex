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

/** Arabic-script letters/digits in a NEW Drive backup password.
 *  Uploads must use English letters/digits (upper/lower case) so the
 *  same password can be typed identically on web and mobile; Arabic
 *  keyboards can silently produce Arabic-Indic digits or letters that
 *  look like the intended secret but are different bytes. Restoring an
 *  OLD backup is not blocked: decrypt/verify still accept Arabic forms
 *  through passwordVariants above. */
const ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
export function hasArabicPasswordText(password: string): boolean {
  return ARABIC_SCRIPT.test(password);
}

/** Error code for a Drive backup password being SET at upload time. */
export function backupPasswordUploadError(password: string): string | null {
  if (hasArabicPasswordText(password)) return 'BACKUP_PASSWORD_ARABIC';
  if (normalizePasswordText(password).length < 8) {
    return 'BACKUP_PASSWORD_TOO_SHORT';
  }
  return null;
}

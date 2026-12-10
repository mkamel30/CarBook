/**
 * Decimal text entry that survives the two things a `type=number` field cannot
 * do for this app's Arabic users.
 *
 * 1. A number input reports `value === ""` while the caret sits on an
 *    incomplete number ("26."), so a controlled field that writes
 *    `Number("") = 0` back into the box erases the text being typed. A pump
 *    price of 26.50 could never be entered — it ended as 2650 or 0.
 * 2. A number input rejects the Arabic decimal separator "٫" (U+066B) that an
 *    Arabic on-screen keyboard sends, and Arabic-Indic digits arrive as their
 *    own code points. Verified in Chromium: "27٫5" becomes "275".
 *
 * So the money fields are `type="text"` with `inputMode="decimal"`, and this is
 * the one place that decides what a typed decimal is allowed to contain: ASCII
 * and Arabic-Indic digits, and at most one separator from either writing system
 * (normalised to "."). Anything else is dropped, which keeps the value parseable
 * without ever blocking a legitimate keystroke.
 */
const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const DECIMAL_SEPARATORS = '٫،,.';

/** Normalised digits plus at most one ".", or "" when nothing usable was typed. */
export function normalizeDecimalText(text: string): string {
  let out = '';
  for (const ch of text) {
    const arabic = ARABIC_INDIC_DIGITS.indexOf(ch);
    if (arabic >= 0) {
      out += String(arabic);
      continue;
    }
    if (ch >= '0' && ch <= '9') {
      out += ch;
      continue;
    }
    if (DECIMAL_SEPARATORS.indexOf(ch) >= 0 && !out.includes('.')) out += '.';
  }
  // A lone "." is not a number the caller can store; keep it as text so the
  // field does not fight the keystroke, and let the parse treat it as 0.
  return out;
}

/**
 * The number to store for normalised text. An incomplete entry ("", ".", "12.")
 * is not a rejection — it is the value it parses to, so the row keeps a usable
 * price while the user is still typing.
 */
export function decimalTextToNumber(text: string): number {
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : 0;
}

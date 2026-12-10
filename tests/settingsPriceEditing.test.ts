import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * Typing a pump price was impossible for the owner's two real inputs.
 *
 * The Settings price row was a `type=number` field whose handler wrote
 * `Number(e.target.value)` back into the box. Measured in Chromium:
 *  * while the caret sits on an incomplete number ("26.") a number input
 *    reports value === "", so Number("") = 0 replaced the text being typed and
 *    "26.50" ended as 2650 or 0;
 *  * the Arabic decimal separator "٫" never reaches a number input at all —
 *    "27٫5" arrives as "275" — and Arabic-Indic digits arrive as their own code
 *    points.
 *
 * The row is a text field with inputMode="decimal" now, and the parse lives in
 * src/services/decimalText.ts (covered behaviourally by
 * tests/decimalText.test.ts). There is still no DOM test environment in this
 * repo, so this file pins the field contract that carries the fix — same
 * approach as tests/fuelEntryModalLayout.test.ts. The typing itself was verified
 * in a real browser, Arabic UI locale, with key events.
 */
const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const SETTINGS_SRC = read('src/components/tabs/SettingsTab.tsx');

const priceAt = SETTINGS_SRC.indexOf("placeholder={t('ph_price')}");
// The element is self-closing, so it runs from its opening tag to the first "/>".
const priceInput = SETTINGS_SRC.slice(SETTINGS_SRC.lastIndexOf('<input', priceAt), SETTINGS_SRC.indexOf('/>', priceAt) + 2);

describe('settings pump-price row is a decimal text field', () => {
  it('found the price row element', () => {
    expect(priceAt).toBeGreaterThan(-1);
    expect(priceInput).toMatch(/^<input/);
  });

  it('is not a number input any more, so the Arabic separator is not dropped', () => {
    expect(priceInput).toMatch(/type="text"/);
    expect(priceInput).not.toMatch(/type="number"/);
    expect(priceInput).toMatch(/inputMode="decimal"/);
  });

  it('shows what the user typed rather than a re-parsed number', () => {
    expect(priceInput).toMatch(/value=\{priceText\[rowKey\]/);
    expect(SETTINGS_SRC).toMatch(/const \[priceText, setPriceText\] = useState<Record<string, string>>\(\{\}\)/);
    expect(priceInput).toMatch(/setPriceText\(\(drafts\) => \(\{ \.\.\.drafts, \[rowKey\]: raw \}\)\)/);
  });

  it('stores the price through the shared normaliser, never Number(e.target.value)', () => {
    expect(priceInput).toMatch(/const raw = normalizeDecimalText\(e\.target\.value\)/);
    expect(priceInput).toMatch(/price: decimalTextToNumber\(raw\)/);
    expect(priceInput).not.toMatch(/Number\(e\.target\.value\)/);
  });

  it('imports the helper it relies on', () => {
    expect(SETTINGS_SRC).toMatch(/import \{ decimalTextToNumber, normalizeDecimalText \} from '@\/services\/decimalText'/);
  });

  it('drops the typed text when a country preset replaces the rows', () => {
    const apply = SETTINGS_SRC.slice(SETTINGS_SRC.indexOf('const applyFuelPreset'), SETTINGS_SRC.indexOf('const handleAutoDetectFuel'));
    expect(apply).toMatch(/setPriceText\(\{\}\)/);
  });
});

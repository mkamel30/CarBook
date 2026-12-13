import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * The fuel modal used to rewrite whichever of liters/total the user had typed
 * whenever the other one changed (40 L became 37.303 after typing the invoice
 * total), and its number inputs dropped the Arabic decimal separator before
 * any handler could see it. Authority now lives in
 * src/services/fuelEntryMath.ts (behaviourally covered by
 * tests/fuelEntryMath.test.ts) and the fields use the shared decimal-text
 * pattern; this file pins the modal contract, same approach as
 * tests/settingsPriceEditing.test.ts.
 */
const ROOT = process.cwd();
const SRC = fs.readFileSync(path.join(ROOT, 'src/components/modals/FuelLogModal.tsx'), 'utf8');

const fieldSlice = (id: string) => {
  const at = SRC.indexOf(`id="${id}"`);
  return SRC.slice(SRC.lastIndexOf('<input', at), SRC.indexOf('/>', at) + 2);
};

describe('fuel modal never silently rewrites a typed pump number', () => {
  it('routes all three money edits through the shared authority model', () => {
    expect(SRC).toMatch(/import \{ derivedFuelField, resolveFuelEdit, type FuelMoneyField \} from '@\/services\/fuelEntryMath'/);
    expect(SRC).toMatch(/applyEdit\('liters', normalizeDecimalText\(e\.target\.value\)\)/);
    expect(SRC).toMatch(/applyEdit\('total', normalizeDecimalText\(e\.target\.value\)\)/);
    expect(SRC).toMatch(/applyEdit\('price', normalizeDecimalText\(e\.target\.value\)\)/);
    expect(SRC).toMatch(/applyEdit\('price', String\(matched\.price\)\)/);
  });

  it('contains no cross-field overwrite expressions any more', () => {
    expect(SRC).not.toMatch(/totalCost \/ price/);
    expect(SRC).not.toMatch(/liters \* price/);
    expect(SRC).not.toMatch(/setFuelForm\(\{ \.\.\.fuelForm, liters, totalCost \}\)/);
    expect(SRC).not.toMatch(/setFuelForm\(\{ \.\.\.fuelForm, totalCost, liters \}\)/);
  });

  it('marks the derived field visibly instead of hiding the computation', () => {
    expect(SRC).toMatch(/const derived = derivedActive \? derivedFuelField\(editOrder\) : null/);
    expect(SRC).toMatch(/derivedHint\('liters'\)/);
    expect(SRC).toMatch(/derivedHint\('total'\)/);
    expect(SRC).toMatch(/derivedHint\('price'\)/);
    expect(SRC).toMatch(/t\('fuel_derived_hint'\)/);
  });

  it('starts a new entry from the preset price and an edit from the stored pair', () => {
    expect(SRC).toMatch(/setEditOrder\(editingFuelId \? \['liters', 'total'\] : \['price'\]\)/);
    expect(SRC).toMatch(/setDerivedActive\(false\)/);
    expect(SRC).toMatch(/setDraft\(null\)/);
  });

  for (const id of ['fuel-liters', 'fuel-total', 'fuel-price']) {
    it(`${id} is a decimal text field that keeps the raw typed text`, () => {
      const slice = fieldSlice(id);
      expect(slice).toMatch(/type="text"/);
      expect(slice).not.toMatch(/type="number"/);
      expect(slice).toMatch(/inputMode="decimal"/);
      expect(slice).toMatch(/value=\{moneyValue\('/);
    });
  }

  it('imports the shared Arabic-decimal normaliser', () => {
    expect(SRC).toMatch(/import \{ decimalTextToNumber, normalizeDecimalText \} from '@\/services\/decimalText'/);
  });
});
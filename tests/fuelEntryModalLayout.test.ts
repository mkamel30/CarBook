import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { DICTIONARIES } from '@/i18n/config';
import { translate } from '@/i18n/resolve';

/**
 * Contract tests for the two fuel-entry UI requests.
 *
 * This repo has no DOM test environment (no jsdom / testing-library), so the
 * geometry and field-ordering cases assert the source contract that carries the
 * fix, exactly like tests/chipLanguageAndDialogFocus.test.ts does. The i18n half
 * is behavioural: the new key is resolved through the real dictionaries.
 */
const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const MODAL_SRC = read('src/components/ui/Modal.tsx');
const FUEL_SRC = read('src/components/modals/FuelLogModal.tsx');
const VEHICLE_SRC = read('src/components/modals/AddVehicleModal.tsx');
const MAINT_SRC = read('src/components/modals/MaintenanceLogModal.tsx');

describe('fuel sheet opens centered', () => {
  it('the shared Modal gained an additive position option that defaults to the bottom sheet', () => {
    expect(MODAL_SRC).toMatch(/position\?:\s*'sheet'\s*\|\s*'center'/);
    expect(MODAL_SRC).toMatch(/position\s*=\s*'sheet'/);
  });

  it('centered docks to items-center with all-round corners', () => {
    expect(MODAL_SRC).toMatch(/centered \? 'items-center[^']*' : 'items-end[^']*'/);
    expect(MODAL_SRC).toMatch(/centered \? 'rounded-2xl' : 'rounded-t-3xl sm:rounded-2xl'/);
  });

  it('the fuel modal asks for the centered placement', () => {
    expect(FUEL_SRC).toMatch(/<Modal[\s\S]*?position="center"/);
  });

  it('the other two dialogs keep the untouched bottom-sheet behaviour', () => {
    expect(VEHICLE_SRC).not.toMatch(/position=/);
    expect(MAINT_SRC).not.toMatch(/position=/);
  });
});

describe('odometer leads the fuel form', () => {
  const markers = [
    'id="fuel-odometer"',
    'modal_fuel_liters_label',
    'modal_fuel_total_label',
    'modal_fuel_price_label',
    'fuel_th_date',
    'modal_fuel_type_label',
    'modal_fuel_notes_label',
  ];

  it('renders the odometer before the quantity, date and fuel-grade fields', () => {
    const positions = markers.map((m) => FUEL_SRC.indexOf(m));
    // Every marker must exist; indexOf returning -1 would silently order-proof anything.
    for (const [i, p] of positions.entries()) expect(p, markers[i]).toBeGreaterThan(-1);
    expect([...positions]).toEqual([...positions].sort((a, b) => a - b));
  });

  it('gives the odometer its own full-width block, numeric keypad and large type', () => {
    const block = FUEL_SRC.slice(FUEL_SRC.indexOf('id="fuel-odometer"'));
    const input = block.slice(0, block.indexOf('/>'));
    expect(input).toMatch(/type="number"/);
    expect(input).toMatch(/inputMode="numeric"/);
    expect(input).toMatch(/text-3xl/);
    // Width is carried by the input, not by a half-width grid cell.
    expect(input).toMatch(/w-full/);
    expect(FUEL_SRC.indexOf('id="fuel-odometer"')).toBeLessThan(FUEL_SRC.indexOf('grid grid-cols-2'));
  });

  it('shows the last known reading next to the label so the user can bump it by a few km', () => {
    expect(FUEL_SRC).toMatch(/t\('fuel_hint_prev_reading',\s*\{\s*odo:\s*minOdometer\s*\}\)/);
  });

  it('leaves the header close control out of the tab ring so open-focus lands on the odometer', () => {
    // useDialogBehaviour focuses the FIRST focusable element in the panel; the
    // header close control used to be it, so the keyboard opened with nothing
    // meaningful focused.
    const header = FUEL_SRC.slice(FUEL_SRC.indexOf('<div className="flex items-center justify-between'), FUEL_SRC.indexOf('<form'));
    expect(header).toMatch(/<button\s+tabIndex=\{-1\}\s+onClick=\{onClose\}/);
  });

  it('keeps the station-critical fields (liters, total) above the metadata fields', () => {
    expect(FUEL_SRC.indexOf('modal_fuel_full_tank_checkbox')).toBeGreaterThan(FUEL_SRC.indexOf('fuel_th_date'));
    expect(FUEL_SRC).toMatch(/type="submit"[\s\S]*?w-full/);
  });
});

describe('adjacent fuel fields share the same height', () => {
  it('reserves matching label space so liters and total inputs line up', () => {
    const liters = FUEL_SRC.slice(FUEL_SRC.indexOf('id="fuel-liters"'));
    const total = FUEL_SRC.slice(FUEL_SRC.indexOf('id="fuel-total"'));
    expect(FUEL_SRC).toMatch(/<div className="flex flex-col rounded-xl border border-amber-500\/30[\s\S]*id="fuel-liters"/);
    expect(FUEL_SRC).toMatch(/<div className="flex flex-col rounded-xl border border-slate-700[\s\S]*id="fuel-total"/);
    expect(liters.slice(0, liters.indexOf('/>'))).toMatch(/mt-auto/);
    expect(total.slice(0, total.indexOf('/>'))).toMatch(/mt-auto/);
    expect(FUEL_SRC.match(/className="mb-1 block min-h-8 text-xs leading-4 text-slate-300"/g)).toHaveLength(2);
  });

  it('gives the date, fuel-type and notes controls the same fixed height', () => {
    for (const id of ['fuel-date', 'fuel-type', 'fuel-notes']) {
      expect(FUEL_SRC).toMatch(new RegExp(`id="${id}"[\\s\\S]{0,160}className="h-11`));
    }
  });
});

describe('fuel_hint_prev_reading is translatable', () => {
  const langs = ['ar', 'en', 'pl'];

  it.each(langs)('resolves in %s with the odometer interpolated', (lang) => {
    const out = translate(DICTIONARIES, lang, 'fuel_hint_prev_reading', { odo: 51234 });
    expect(out).toContain('51234');
    expect(out).not.toContain('{odo}');
    expect(out).not.toBe('fuel_hint_prev_reading');
  });

  it('differs per language rather than being a single hardcoded string', () => {
    const outs = langs.map((lang) => translate(DICTIONARIES, lang, 'fuel_hint_prev_reading', { odo: 1 }));
    expect(new Set(outs).size).toBe(3);
  });
});

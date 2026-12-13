import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { DICTIONARIES } from '@/i18n/config';

/**
 * S5 contract: the eight settings cards are grouped into five sections behind a
 * sticky index, the two long-tail editors (fuel-type table, theme grid) open as
 * sheets, and theme copy comes from the dictionaries instead of the English
 * strings in the theme registry.
 */
const ROOT = process.cwd();
const SRC = fs.readFileSync(path.join(ROOT, 'src/components/tabs/SettingsTab.tsx'), 'utf8');
const LANGS = ['ar', 'en', 'pl'] as const;

const hasKey = (key: string, lang: string) => key in DICTIONARIES[lang];
const at = (marker: string) => {
  const i = SRC.indexOf(marker);
  expect(i, `missing ${marker}`).toBeGreaterThanOrEqual(0);
  return i;
};

describe('section index', () => {
  it('declares five groups with stable anchors', () => {
    const ids = [...SRC.matchAll(/\{ id: '(sg-[a-z]+)', labelKey: '([a-z_]+)'/g)].map((m) => [m[1], m[2]]);
    expect(ids.map((x) => x[0])).toEqual(['sg-account', 'sg-fuel', 'sg-alerts', 'sg-appearance', 'sg-ai']);
    for (const [, key] of ids) expect(key.startsWith('setg_'), key).toBe(true);
  });

  it('pins the chip row to the top and jumps by anchor id', () => {
    expect(SRC).toMatch(/className="sticky top-\[calc\(env\(safe-area-inset-top\)\+4\.25rem\)\] z-20 -mx-1 overflow-x-auto/);
    expect(SRC).toMatch(/aria-label=\{t\('set_index_aria'\)\}/);
    expect(SRC).toMatch(/onClick=\{\(\) => jumpTo\(g\.id\)\}/);
    expect(SRC).toMatch(/scrollIntoView\(\{ behavior: 'smooth', block: 'start' \}\)/);
    // Sideways scroll instead of a second wrapped bar.
    expect(SRC).toMatch(/flex w-max gap-1\.5/);
  });

  it('renders the headings in the same order as the index', () => {
    const heads = [0, 1, 2, 3, 4].map((i) => at(`groupHead(SETTINGS_GROUPS[${i}])`));
    expect([...heads].sort((a, b) => a - b)).toEqual(heads);
    expect(SRC).toMatch(/id=\{g\.id\} className="scroll-mt-\[7\.5rem\]/);
  });

  it('keeps the card order behind the groups (account, fuel, alerts, appearance, ai)', () => {
    const order = [
      "t('set_account_title')",
      "t('set_backup_title')",
      "t('set_fuel_pricing_title')}",
      "t('notif_title')",
      "t('set_lang_title')",
      "t('set_theme_title')}",
      "t('set_ai_title')",
      "t('update_current_version'",
    ].map(at);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});

describe('long-tail editors are sheets', () => {
  it('fuel-type rows moved behind an explicit editor button', () => {
    expect(SRC).toMatch(/onClick=\{\(\) => setFuelSheet\(true\)\}/);
    expect(SRC).toMatch(/t\('set_fuel_types_count', \{ n: settings\.fuelTypes\?\.length \|\| 0 \}\)/);
    expect(SRC).toMatch(/<Modal isOpen=\{fuelSheet\} onClose=\{\(\) => setFuelSheet\(false\)\}/);
    // The editor itself still uses the Arabic-decimal text field pattern.
    expect(SRC).toMatch(/inputMode="decimal"/);
    expect(SRC).toMatch(/normalizeDecimalText\(e\.target\.value\)/);
  });

  it('theme grid moved behind a change-theme button and picks close the sheet', () => {
    expect(SRC).toMatch(/onClick=\{\(\) => setThemeSheet\(true\)\}/);
    expect(SRC).toMatch(/<Modal isOpen=\{themeSheet\} onClose=\{\(\) => setThemeSheet\(false\)\}/);
    expect(SRC).toMatch(/setTheme\(th\.code\);\n\s*setThemeSheet\(false\);/);
    expect(SRC).toMatch(/t\('set_theme_current_label'\)/);
  });

  it('theme copy comes from the dictionaries, never from the registry strings', () => {
    expect(SRC).not.toMatch(/th\.description/);
    expect(SRC).not.toMatch(/current\.description/);
    expect(SRC).toMatch(/t\(`theme_\$\{th\.code\}_desc`\)/);
    expect(SRC).toMatch(/t\(`theme_\$\{current\.code\}_desc`\)/);
  });
});

describe('AI header no longer fights the title', () => {
  it('drops the pulse and lets the header wrap', () => {
    expect(SRC).not.toMatch(/animate-pulse/);
    const head = at("t('set_ai_title')");
    const headerRow = SRC.slice(head - 400, head);
    expect(headerRow).toMatch(/flex-wrap items-center justify-between/);
    expect(headerRow).toMatch(/min-w-0/);
    expect(SRC.slice(head, head + 400)).toMatch(/className="inline-flex shrink-0 items-center/);
  });

  it('every status chip header uses the same wrap-safe row', () => {
    // AI + notifications: a long Arabic title must never be squeezed by its chip.
    expect(SRC.match(/flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3/g)?.length)
      .toBeGreaterThanOrEqual(2);
  });
});

describe('new settings keys are complete', () => {
  const keys = [
    'setg_account_data',
    'setg_fuel',
    'setg_alerts',
    'setg_appearance',
    'setg_ai_version',
    'set_index_aria',
    'set_fuel_edit_btn',
    'set_fuel_types_count',
    'set_theme_current_label',
    'set_theme_change_btn',
    'theme_material_desc',
    'theme_glass_desc',
    'theme_light_desc',
    'theme_terminal_desc',
  ];

  it.each(keys)('%s resolves in Arabic, English and Polish', (key) => {
    for (const lang of LANGS) expect(hasKey(key, lang), `${key}/${lang}`).toBe(true);
  });

  it('every theme code in the registry has a description key', () => {
    const themeSrc = fs.readFileSync(path.join(ROOT, 'src/theme/context.tsx'), 'utf8');
    const codes = [...themeSrc.matchAll(/code: '([a-z]+)'/g)].map((m) => m[1]);
    expect(codes.length).toBeGreaterThanOrEqual(4);
    for (const code of codes) {
      expect(hasKey(`theme_${code}_desc`, 'ar'), `theme_${code}_desc`).toBe(true);
    }
  });

  it('the placeholder survives interpolation in all three locales', () => {
    for (const lang of LANGS) {
      const value = DICTIONARIES[lang].set_fuel_types_count;
      expect(value, lang).toContain('{n}');
    }
  });
});

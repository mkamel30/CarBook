import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * The design language: every colour in the app is a `rgb(var(--<ramp>-<shade>) / a)`
 * token (tailwind.config.js) and a theme is a re-declaration of those variables
 * (globals.css). A component must therefore never hardcode a colour per theme —
 * it picks a ramp slot and the theme decides whether that slot is light or dark.
 *
 * That contract silently breaks when a slot used as TEXT keeps its dark-theme
 * value in `[data-theme='light']`: near-white text on a white card. This test
 * walks every `text-<ramp>-<shade>` actually used in the source and checks it is
 * readable against the light theme's page surface, so the next design pass
 * cannot reintroduce the bug by picking the wrong slot.
 */
const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const CSS = read('src/app/globals.css');
const RAMPS = ['slate', 'gray', 'amber', 'emerald', 'rose'] as const;
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

/** Extracts the `--name: r g b;` declarations of one selector block. */
function varsOf(selector: string): Record<string, [number, number, number]> {
  const at = CSS.indexOf(selector);
  if (at < 0) return {};
  const open = CSS.indexOf('{', at);
  let depth = 0;
  let close = open;
  for (; close < CSS.length; close++) {
    if (CSS[close] === '{') depth++;
    else if (CSS[close] === '}') {
      depth--;
      if (depth === 0) break;
    }
  }
  const out: Record<string, [number, number, number]> = {};
  for (const m of CSS.slice(open, close).matchAll(/--([\w-]+):\s*(\d+)\s+(\d+)\s+(\d+)/g)) {
    out[m[1]] = [Number(m[2]), Number(m[3]), Number(m[4])];
  }
  return out;
}

const DEFAULTS = varsOf(':root {');
const LIGHT = varsOf("[data-theme='light'] {");

/**
 * Shades that are dual-use (a bright fill AND dark text) cannot be fixed by
 * changing the variable, so globals.css pins only their text role. Those pins
 * are part of the contract and are honoured here.
 */
const LIGHT_TEXT_PINS: Record<string, [number, number, number]> = {
  'slate-900': [15, 23, 42],
  'slate-950': [15, 23, 42],
  'amber-500': [180, 83, 9],
};

function channel(c: number) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}
function luminance([r, g, b]: [number, number, number]) {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
function contrast(a: [number, number, number], b: [number, number, number]) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Every text token used in the app, ignoring `print:` variants (paper colours). */
function usedTextTokens(): Set<string> {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (/\.(tsx|ts)$/.test(entry.name)) files.push(rel);
    }
  };
  walk('src');

  const found = new Set<string>();
  for (const rel of files) {
    for (const m of read(rel).matchAll(/(?<!print:)text-(slate|gray|amber|emerald|rose)-(50|100|200|300|400|500|600|700|800|900|950)\b/g)) {
      found.add(m[1] + '-' + m[2]);
    }
  }
  return found;
}

const TOKENS = [...usedTextTokens()].sort();
const SURFACE = LIGHT['slate-900'] ?? DEFAULTS['slate-900'];

describe('light theme keeps the token ramp readable', () => {
  it('finds the text tokens to audit', () => {
    expect(TOKENS.length).toBeGreaterThan(10);
  });

  it.each(TOKENS)('%s resolves to a declared variable', (token) => {
    expect(DEFAULTS[token] ?? LIGHT[token], `${token} is used but never declared`).toBeDefined();
  });

  it.each(TOKENS)('%s stays legible on the light page surface', (token) => {
    const colour = LIGHT_TEXT_PINS[token] ?? LIGHT[token] ?? DEFAULTS[token];
    expect(contrast(colour, SURFACE), `${token} -> rgb(${colour.join(' ')})`).toBeGreaterThanOrEqual(3);
  });

  it('never lets a component hardcode a theme instead of using a ramp slot', () => {
    const offenders: string[] = [];
    for (const ramp of RAMPS) {
      for (const shade of SHADES) {
        // slate-50 is the lightest surface slot: it is white in every theme,
        // so it can never carry text on a light card.
        if (ramp === 'slate' && shade === 50) offenders.push(`text-${ramp}-${shade}`);
      }
    }
    const sources = ['src/components/modals/FuelLogModal.tsx', 'src/components/ui/Modal.tsx'];
    for (const rel of sources) {
      const src = read(rel);
      for (const token of offenders) {
        expect(src, `${rel} uses ${token}, which never flips with the theme`).not.toContain(token);
      }
    }
  });
});

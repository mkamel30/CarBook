import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * The typography contract, the sibling of the colour contract in
 * `themeTokenContrast.test.ts`.
 *
 * Two rules hold this together:
 *
 * 1. Arabic is a first-class language, not a fallback. Cairo is self-hosted
 *    from /fonts and reached through `--app-font`, so the APK renders the same
 *    Arabic as the web app and needs no network at first launch. A remote
 *    stylesheet anywhere in either entry point breaks that silently — the phone
 *    just shows the WebView system font and nobody notices until someone
 *    compares the two.
 * 2. Size and weight come from the scale, never from an ad-hoc value. Tailwind's
 *    defaults are built for Latin at desktop distances; `text-[11px]` is how
 *    fine print crept back in.
 *
 * These are source-contract assertions because the repo has no DOM test
 * environment: they check the declarations that produce the rendering.
 */
const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const CSS = read('src/app/globals.css');
const TW = read('tailwind.config.js');
const WEB_LAYOUT = read('src/app/layout.tsx');
const MOBILE_HTML = read('mobile/index.html');
const MOBILE_TAILWIND = read('mobile/tailwind.config.cjs');

function sourceFiles(): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (/\.(tsx|ts)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) files.push(rel);
    }
  };
  for (const dir of ['src', path.join('mobile', 'src')]) {
    if (fs.existsSync(path.join(ROOT, dir))) walk(dir);
  }
  return files;
}

const FILES = sourceFiles();
const ALL_SRC = FILES.map(read).join('\n');

/** The woff2 magic number: `wOF2`. */
const WOFF2 = Buffer.from([0x77, 0x4f, 0x46, 0x32]);

describe('Arabic typeface is self-hosted, on both surfaces', () => {
  const SUBSETS = ['cairo-arabic.woff2', 'cairo-latin-ext.woff2', 'cairo-latin.woff2'];

  it.each(SUBSETS)('%s is committed for the web app and the APK', (file) => {
    for (const dir of [path.join('public', 'fonts'), path.join('mobile', 'public', 'fonts')]) {
      const abs = path.join(ROOT, dir, file);
      expect(fs.existsSync(abs), `${dir}/${file} missing`).toBe(true);
      const bytes = fs.readFileSync(abs);
      expect(bytes.subarray(0, 4), `${file} is not woff2`).toEqual(WOFF2);
      expect(bytes.length, `${file} looks truncated`).toBeGreaterThan(4096);
    }
  });

  it('declares Cairo as a variable 400-900 face served from /fonts', () => {
    const faces = CSS.match(/@font-face\s*\{[^}]*\}/g) || [];
    expect(faces.length).toBeGreaterThanOrEqual(3);
    for (const face of faces) {
      expect(face).toMatch(/font-family:\s*'Cairo( Arabic)?'/);
      expect(face).toMatch(/font-weight:\s*400 900/);
      expect(face).toMatch(/font-display:\s*swap/);
      expect(face).toMatch(/url\('\/fonts\/cairo-[a-z-]+\.woff2'\)/);
    }
  });

  it('provides an Arabic-only face so mono themes can still reach Cairo', () => {
    expect(CSS).toMatch(/font-family:\s*'Cairo Arabic'/);
    expect(CSS).toMatch(/unicode-range:\s*U\+0600-06FF[^;]*;/);
  });

  it('loads no font from a remote host in either entry point', () => {
    for (const [name, src] of [['src/app/layout.tsx', WEB_LAYOUT], ['mobile/index.html', MOBILE_HTML]] as const) {
      expect(src, `${name} still fetches a webfont`).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    }
    expect(CSS).not.toMatch(/@import\s+url\(https?:/);
    expect(ALL_SRC).not.toMatch(/fonts\.googleapis\.com/);
  });

  it('preloads the Arabic subset on the web surface', () => {
    expect(WEB_LAYOUT).toMatch(/rel="preload"[\s\S]{0,200}\/fonts\/cairo-arabic\.woff2/);
    expect(WEB_LAYOUT).toMatch(/as="font"/);
  });
});

describe('one font stack drives every theme', () => {
  it('maps font-sans to --app-font instead of Tailwind\'s Latin default', () => {
    // `font-sans` on <body> is a class, so it outranks `body { font-family: … }`
    // in globals.css; without this mapping the theme stack is discarded.
    expect(TW).toMatch(/sans:\s*\['var\(--app-font\)'\]/);
    expect(TW).toMatch(/mono:\s*\['var\(--font-mono\)'\]/);
  });

  it('keeps Cairo in the light theme', () => {
    const block = CSS.slice(CSS.indexOf("[data-theme='light'] {"));
    expect(block.slice(0, 900)).toMatch(/--app-font:\s*var\(--font-cairo\)/);
  });

  it('gives the terminal theme Arabic before the mono families', () => {
    const block = CSS.slice(CSS.indexOf("[data-theme='terminal'] {"));
    expect(block.slice(0, 900)).toMatch(/--app-font:\s*'Cairo Arabic',/);
  });

  it('has the mobile shell reuse the root config verbatim', () => {
    expect(MOBILE_TAILWIND).toMatch(/require\('\.\.\/tailwind\.config\.js'\)/);
  });
});

describe('the type scale is the only source of text size', () => {
  it('floors the scale at 13px and lifts the display sizes', () => {
    expect(TW).toMatch(/xs:\s*\['0\.8125rem'/);
    expect(TW).toMatch(/sm:\s*\['0\.9375rem'/);
    expect(TW).toMatch(/base:\s*\['1\.0625rem'/);
    expect(TW).toMatch(/'2xl':\s*\['1\.625rem'/);
    expect(TW).toMatch(/'3xl':\s*\['2\.125rem'/);
  });

  it('lifts the weights so bold Arabic actually reads bold', () => {
    expect(TW).toMatch(/medium:\s*'600'/);
    expect(TW).toMatch(/semibold:\s*'700'/);
    expect(TW).toMatch(/bold:\s*'800'/);
    expect(TW).toMatch(/extrabold:\s*'900'/);
  });

  it('forbids sub-13px arbitrary text sizes', () => {
    const offenders: string[] = [];
    for (const rel of FILES) {
      const hits = read(rel).match(/text-\[(\d(?:\.\d+)?)px\]/g) || [];
      for (const hit of hits) {
        const px = parseFloat(hit.replace(/text-\[|px\]/g, ''));
        if (px < 13) offenders.push(`${rel}: ${hit}`);
      }
    }
    expect(offenders, `text below the 13px floor:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('widens truncated headings so Arabic descenders survive overflow:hidden', () => {
    expect(CSS).toMatch(/h1\.truncate,\s*h2\.truncate,\s*h3\.truncate,\s*h4\.truncate\s*\{\s*line-height:\s*1\.75/);
  });
});

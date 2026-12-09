/** @type {import('tailwindcss').Config} */

const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

/** Maps a colour ramp onto the CSS custom properties declared in globals.css. */
function ramp(prefix) {
  const out = {};
  for (const shade of SHADES) {
    out[shade] = `rgb(var(--${prefix}-${shade}) / <alpha-value>)`;
  }
  return out;
}

module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        slate: ramp('slate'),
        gray: ramp('gray'),
        amber: ramp('amber'),
        emerald: ramp('emerald'),
        rose: ramp('rose'),
        m3: {
          surface: 'rgb(var(--m3-surface) / <alpha-value>)',
          'surface-dim': 'rgb(var(--m3-surface-dim) / <alpha-value>)',
          'surface-container-lowest': 'rgb(var(--m3-container-lowest) / <alpha-value>)',
          'surface-container-low': 'rgb(var(--m3-container-low) / <alpha-value>)',
          'surface-container': 'rgb(var(--m3-container) / <alpha-value>)',
          'surface-container-high': 'rgb(var(--m3-container-high) / <alpha-value>)',
          'surface-container-highest': 'rgb(var(--m3-container-highest) / <alpha-value>)',
          primary: 'rgb(var(--m3-primary) / <alpha-value>)',
          'primary-container': 'rgb(var(--m3-primary-container) / <alpha-value>)',
          'on-primary': 'rgb(var(--m3-on-primary) / <alpha-value>)',
          'on-surface': 'rgb(var(--m3-on-surface) / <alpha-value>)',
          'on-surface-variant': 'rgb(var(--m3-on-surface-variant) / <alpha-value>)',
          outline: 'rgb(var(--m3-outline) / <alpha-value>)',
          'outline-variant': 'rgb(var(--m3-outline-variant) / <alpha-value>)',
        },
      },
      borderRadius: {
        card: 'var(--radius-card)',
        panel: 'var(--radius-panel)',
        '3xl': '1.75rem', // 28px standard M3 dialog / sheet
        '2xl': '1.25rem', // 20px standard M3 card
        '4xl': '2rem',    // 32px large container
      },
      boxShadow: {
        card: 'var(--shadow-card)',
      },
      /**
       * `font-sans` must resolve to --app-font, not Tailwind's stock Latin
       * stack: <body> carries the `font-sans` utility, and a class outranks the
       * `body { font-family: var(--app-font) }` rule in globals.css, so Cairo
       * (and every per-theme override of it) was being silently discarded.
       */
      fontFamily: {
        sans: ['var(--app-font)'],
        mono: ['var(--font-mono)'],
      },
      /**
       * Type scale, deliberately larger than Tailwind's defaults: Arabic needs
       * more x-height and more leading than Latin to stay scannable at arm's
       * length in a car park, which is where most of these entries are read.
       */
      fontSize: {
        xs: ['0.8125rem', { lineHeight: '1.65' }], // 13px — the app's floor
        sm: ['0.9375rem', { lineHeight: '1.6' }], // 15px body
        base: ['1.0625rem', { lineHeight: '1.6' }], // 17px
        lg: ['1.1875rem', { lineHeight: '1.5' }], // 19px section titles
        xl: ['1.375rem', { lineHeight: '1.4' }], // 22px
        '2xl': ['1.625rem', { lineHeight: '1.3' }], // 26px key figures
        '3xl': ['2.125rem', { lineHeight: '1.2' }], // 34px odometer
        '4xl': ['2.5rem', { lineHeight: '1.15' }],
        '5xl': ['2.875rem', { lineHeight: '1.1' }],
        '6xl': ['3.25rem', { lineHeight: '1.05' }],
        '7xl': ['3.625rem', { lineHeight: '1' }],
      },
      /** Cairo is a variable 400-900 face, so the whole ramp is real. */
      fontWeight: {
        medium: '600',
        semibold: '700',
        bold: '800',
        extrabold: '900',
        black: '900',
      },
    },
  },
  plugins: [],
};

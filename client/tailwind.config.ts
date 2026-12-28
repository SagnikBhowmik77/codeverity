import type { Config } from 'tailwindcss';

// Colours are CSS variables from app/globals.css, so one attribute on <html> switches the theme.
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;
const COLOURS = ['page', 'panel', 'sunken', 'line', 'edge', 'ink', 'muted', 'accent', 'on-accent', 'cta', 'on-cta', 'good', 'danger', 'warn', 'data', 'mark', 'on-mark', 'side', 'side-on', 'side-ink', 'side-muted', 'field', 'field-ink', 'paper', 'paper-ink'];

export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    colors: { transparent: 'transparent', current: 'currentColor', ...Object.fromEntries(COLOURS.map((c) => [c, v(c)])) },
    // Small, exact corners. Only people and dots are round.
    borderRadius: { none: '0', sm: '3px', DEFAULT: '5px', md: '5px', lg: '6px', xl: '8px', full: '9999px' },
    boxShadow: { none: 'none', DEFAULT: 'var(--shadow)', lg: 'var(--shadow-up)', up: 'var(--shadow-up)' },
    // From xl up it is a heading or a figure, set in the narrow heading font.
    fontSize: {
      xs: ['0.8125rem', '1.4'], sm: ['0.9375rem', '1.45'], base: ['1rem', '1.6'], lg: ['1.125rem', '1.5'],
      xl: ['1.5rem', '1.15'], '2xl': ['1.875rem', '1.1'], '3xl': ['2.5rem', '1.05'], '4xl': ['3rem', '1'],
      '5xl': ['3.75rem', '0.95'], '6xl': ['4.75rem', '0.92'], '7xl': ['6rem', '0.9'], '8xl': ['7.5rem', '0.88'],
    },
    letterSpacing: { tight: '-0.005em', normal: '0' },
    extend: {
      fontFamily: {
        head: ['var(--font-head)', 'Arial Narrow', 'sans-serif'],
        sans: ['var(--font-body)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-code)', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
} satisfies Config;

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Doto"', '"Space Mono"', 'monospace'],
        sans: ['"Space Grotesk"', '"DM Sans"', 'system-ui', 'sans-serif'],
        mono: ['"Space Mono"', '"JetBrains Mono"', 'monospace'],
      },
      colors: {
        n: {
          black: 'var(--black)',
          surface: 'var(--surface)',
          raised: 'var(--surface-raised)',
          border: 'var(--border)',
          'border-vis': 'var(--border-visible)',
          disabled: 'var(--text-disabled)',
          secondary: 'var(--text-secondary)',
          primary: 'var(--text-primary)',
          display: 'var(--text-display)',
          accent: 'var(--accent)',
          success: 'var(--success)',
          warning: 'var(--warning)',
          interactive: 'var(--interactive)',
        },
      },
      spacing: {
        '2xs': '2px',
        'xs': '4px',
        'sm': '8px',
        'md': '16px',
        'lg': '24px',
        'xl': '32px',
        '2xl': '48px',
        '3xl': '64px',
        '4xl': '96px',
      },
      borderRadius: {
        'technical': '4px',
        'compact': '8px',
        'card': '12px',
        'pill': '999px',
      },
    },
  },
  plugins: [],
};

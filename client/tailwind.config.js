/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        kb: {
          bg: 'var(--kb-bg)',
          card: 'var(--kb-card)',
          surface: 'var(--kb-surface)',
          primary: 'var(--kb-primary)',
          'primary-fg': 'var(--kb-primary-fg)',
          secondary: 'var(--kb-secondary)',
          accent: 'var(--kb-accent)',
          'accent-fg': 'var(--kb-accent-fg)',
          text: 'var(--kb-text)',
          muted: 'var(--kb-muted)',
          border: 'var(--kb-border)',
          live: 'var(--kb-live)',
          success: 'var(--kb-success)',
          danger: 'var(--kb-danger)',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
    },
  },
  plugins: [],
};

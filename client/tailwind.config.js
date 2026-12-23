/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        kb: {
          bg: '#0b0d1f',
          sidebar: '#12152e',
          surface: '#181c38',
          card: '#1c2142',
          border: '#2a2f55',
          accent: '#6c5ce7',
          'accent-hover': '#7c6cf0',
          'accent-muted': '#4f46e5',
          live: '#ef4444',
          text: '#f8fafc',
          muted: '#94a3b8',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        glow: '0 0 24px rgba(108, 92, 231, 0.25)',
      },
    },
  },
  plugins: [],
};

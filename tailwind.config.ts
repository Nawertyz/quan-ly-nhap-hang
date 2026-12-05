import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  // Button tạo class động `btn-${variant}` nên cần safelist
  safelist: ['btn-primary', 'btn-secondary', 'btn-danger', 'btn-ghost'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#faf7ff', 100: '#f3edff', 200: '#e6dbff', 300: '#d2bfff',
          400: '#b89aff', 500: '#9f78f5', 600: '#8556e0', 700: '#6d41c2',
          800: '#58379c', 900: '#472f7d',
        },
        naw: { pink: '#f0539a' },
      },
      fontFamily: {
        sans: ['"Be Vietnam Pro"', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: { card: '0 1px 2px rgba(88,55,156,.06), 0 4px 14px rgba(88,55,156,.06)' },
    },
  },
  plugins: [],
} satisfies Config

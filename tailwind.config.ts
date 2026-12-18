import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  // Button tạo class động `btn-${variant}` nên cần safelist
  safelist: ['btn-primary', 'btn-secondary', 'btn-danger', 'btn-ghost'],
  theme: {
    extend: {
      colors: {
        // Màu thương hiệu lấy từ hồng của logo Naw Store, đậm lên để chữ trắng đạt WCAG AA (600: 6,4:1).
        brand: {
          50: '#fdf5f8', 100: '#fae6ee', 200: '#f3c9da', 300: '#e9a1be',
          400: '#d96e98', 500: '#c44b7b', 600: '#a83263', 700: '#8c2551',
          800: '#721f43', 900: '#5c1b38',
        },
        // Viền ô nhập: tương phản ≥ 3:1 với nền trắng (WCAG 1.4.11).
        line: { input: '#8a8580' },
      },
      fontFamily: {
        sans: ['"Be Vietnam Pro"', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: { card: '0 1px 2px rgba(28,25,23,.05), 0 2px 8px rgba(28,25,23,.04)' },
    },
  },
  plugins: [],
} satisfies Config

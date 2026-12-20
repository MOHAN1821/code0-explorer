import typography from '@tailwindcss/typography';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('tailwindcss').Config} */
export default {
  content: [path.join(dir, 'index.html'), path.join(dir, 'src/**/*.{js,jsx}')],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: '#0d0f14', 2: '#12151c' },
        panel: { DEFAULT: '#161a23', 2: '#1b202b', 3: '#222837' },
        line: { DEFAULT: '#262c3a', 2: '#323a4c' },
        fg: { DEFAULT: '#e6e9f0', 2: '#a7afc0', 3: '#747d91' },
        accent: { DEFAULT: '#7c5cff', 2: '#9b84ff', 3: '#6b4cf0' },
        ok: '#34c77b',
        warn: '#f0b24a',
        bad: '#f2667a',
      },
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'Cascadia Code', 'Fira Code', 'Consolas', 'ui-monospace', 'monospace'],
      },
      keyframes: { rise: { from: { transform: 'translateY(8px)', opacity: 0 } }, fade: { from: { opacity: 0 } } },
      animation: { rise: 'rise .2s ease-out', fade: 'fade .2s ease-out' },
    },
  },
  plugins: [typography],
};

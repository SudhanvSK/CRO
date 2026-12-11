/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ["'IBM Plex Mono'", "'JetBrains Mono'", "'Cascadia Mono'", 'Consolas', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'monospace'],
        mono: ["'IBM Plex Mono'", "'JetBrains Mono'", "'Cascadia Mono'", 'Consolas', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'monospace'],
      },
      colors: {
        midnight: '#070b14',
        surface: {
          50: '#f8fafc',
          900: '#0f172a',
          950: '#090d16',
        },
        glass: {
          border: 'rgba(255, 255, 255, 0.08)',
          bg: 'rgba(15, 23, 42, 0.65)',
          highlight: 'rgba(255, 255, 255, 0.12)',
        },
        neon: {
          cyan: '#06b6d4',
          violet: '#8b5cf6',
          blue: '#3b82f6',
        },
      },
      boxShadow: {
        tactile: '0 8px 32px 0 rgba(0, 0, 0, 0.37), inset 0 1px 0 0 rgba(255, 255, 255, 0.1)',
        'tactile-hover': '0 12px 40px 0 rgba(0, 0, 0, 0.45), inset 0 1px 0 0 rgba(255, 255, 255, 0.18)',
        gauge: 'inset 0 2px 4px 0 rgba(0, 0, 0, 0.5), 0 1px 2px 0 rgba(255, 255, 255, 0.05)',
      },
      backdropBlur: {
        glass: '16px',
      },
    },
  },
  plugins: [],
};

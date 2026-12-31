/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // Tailwind only ships steps of 5, and silently drops anything else: `bg-white/12` used to
      // produce no CSS at all. Every whole step works here; opacityClasses.test.ts guards the rest.
      opacity: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [i, String(i / 100)])),
      colors: {
        colony: {
          ink: '#0D1117',
          panel: '#121822',
          basalt: '#1E242E',
          slate: '#2A3140',
          border: 'rgba(148, 163, 184, 0.18)',
          ochre: '#B86B35',
          rust: '#8C4B24',
          coral: '#F97316',
          amber: '#F59E0B',
        },
        // HUD surfaces are solid so text keeps its contrast over any part of the colony.
        hud: {
          panel: '#121822',
          sunken: '#0D1117',
          raised: '#1C2433',
          line: 'rgba(148, 163, 184, 0.18)',
          'line-strong': 'rgba(148, 163, 184, 0.36)',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        glass: '0 16px 40px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.06)',
        popover: '0 20px 50px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.08)',
        panel: '0 10px 28px rgba(0, 0, 0, 0.4)',
      },
    },
  },
  plugins: [],
};

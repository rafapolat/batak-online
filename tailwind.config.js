/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Figtree', 'system-ui', '-apple-system', 'sans-serif'],
        serif: ['"Libre Caslon Text"', 'Georgia', 'serif'],
      },
      colors: {
        felt: {
          light: '#1d5040',
          mid: '#123a2f',
          dark: '#071814',
        },
      },
    },
  },
  plugins: [],
};

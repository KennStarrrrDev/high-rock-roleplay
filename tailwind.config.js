/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        sky: {
          50: '#ecfdf6',
          100: '#d1faec',
          200: '#a7f3da',
          300: '#6eebc4',
          400: '#48e4a3',
          500: '#22d688',
          600: '#15b36e',
          700: '#138f5a',
          800: '#14714b',
          900: '#135c3f',
          950: '#053322',
        },
        forest: {
          50: '#f0fdf4',
          100: '#dcfce7',
          200: '#bbf7d0',
          300: '#86efac',
          400: '#4ade80',
          500: '#16a34a',
          600: '#15803d',
          700: '#14532d',
          800: '#0c1f15',
          900: '#081410',
          950: '#040a07',
        },
      },
    },
    keyframes: {
      kenburns: {
        '0%': { transform: 'scale(1.18)' },
        '100%': { transform: 'scale(1)' },
      },
    },
    animation: {
      kenburns: 'kenburns 6.6s ease-out forwards',
    },
  },
  plugins: [],
};

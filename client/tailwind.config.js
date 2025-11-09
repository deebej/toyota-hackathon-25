/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        toyotaRed: '#EB0A1E',
        toyotaWhite: '#FFFFFF',
        toyotaLightGray: '#F5F5F5',
        toyotaDarkGray: '#1F1F1F'
      }
    }
  },
  plugins: []
};
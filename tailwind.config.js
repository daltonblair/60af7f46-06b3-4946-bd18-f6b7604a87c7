/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#17283d',
        muted: '#718096',
        canvas: '#f5f7fa',
        line: '#e7edf3',
        navy: '#102d4b',
        teal: '#159b91',
      },
      boxShadow: {
        card: '0 10px 32px rgba(27, 55, 82, 0.06)',
      },
    },
  },
  plugins: [],
};

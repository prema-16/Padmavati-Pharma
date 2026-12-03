/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  darkMode: "class",
  theme: {
    screens: {
      xs: "375px",
      sm: "640px",
      md: "768px",
      lg: "1024px",
      xl: "1280px",
      "2xl": "1536px",
    },
    extend: {
      colors: {
        primary: {
          DEFAULT: "#10283F",
          dark: "#0B1D2E",
          mid: "#183856",
          soft: "#1E4263",
          light: "#EEF3F8",
        },
        secondary: {
          DEFAULT: "#0D9488",
          dark: "#0F766E",
          light: "#E6F7F5",
        },
        accent: {
          DEFAULT: "#0D9488",
          bright: "#14B8A6",
          dark: "#0F766E",
          light: "#E6F7F5",
        },
      },
      fontFamily: {
        sans: ["Inter", "Poppins", "system-ui", "-apple-system", "sans-serif"],
      },
      boxShadow: {
        "saas-sm": "0 1px 2px 0 rgba(16, 40, 63, 0.04)",
        "saas-md": "0 8px 24px -6px rgba(16, 40, 63, 0.08), 0 2px 6px -2px rgba(16, 40, 63, 0.04)",
        "saas-lg": "0 20px 50px -12px rgba(11, 29, 46, 0.22)",
      },
      spacing: {
        "safe-bottom": "env(safe-area-inset-bottom)",
      },
    },
  },
  plugins: [],
};

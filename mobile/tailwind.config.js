/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./App.{js,jsx,ts,tsx}", "./src/**/*.{js,jsx,ts,tsx}"],
  presets: [require("nativewind/preset")],
  darkMode: "media",
  theme: {
    extend: {
      colors: {
        // HAIN Brand Colors
        primary: {
          50: "#e6ece9",
          100: "#c2d4cb",
          200: "#9bbaa9",
          300: "#749f87",
          400: "#4d856d",
          500: "#194132", // Main dark green
          600: "#163a2c",
          700: "#123226",
          800: "#0e2a20",
          900: "#0a221a",
          DEFAULT: "#194132",
        },
        secondary: {
          50: "#fdf3ed",
          100: "#fbe4d4",
          200: "#f8c9aa",
          300: "#f4a87d",
          400: "#d98654",
          500: "#CD6C37", // Orange accent
          600: "#b85e2f",
          700: "#a35028",
          800: "#8a4321",
          900: "#71361a",
          DEFAULT: "#CD6C37",
        },
        amber: {
          500: "#CD6C37", // Sign in button (same as secondary)
          600: "#b85e2f",
        },
        gray: {
          50: "#f9fafb",
          100: "#f3f4f6",
          200: "#e5e7eb",
          300: "#d1d5db",
          400: "#9ca3af",
          500: "#6b7280",
          600: "#4b5563",
          700: "#374151",
          800: "#1f2937",
          900: "#111827",
        },
      },
      fontFamily: {
        montserrat: ["Montserrat_400Regular"],
        "montserrat-medium": ["Montserrat_500Medium"],
        "montserrat-semibold": ["Montserrat_600SemiBold"],
        "montserrat-bold": ["Montserrat_700Bold"],
        "montserrat-italic": ["Montserrat_400Regular_Italic"],
        "montserrat-bold-italic": ["Montserrat_700Bold_Italic"],
      },
    },
  },
  plugins: [],
};

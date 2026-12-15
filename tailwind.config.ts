import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          primary: "#2563EB",
          deep: "#1E40AF",
          light: "#EFF6FF",
          accent: "#38BDF8",
          bg: "#F8FAFC",
          text: "#0F172A",
          success: "#16A34A",
          error: "#DC2626",
        },
      },
      fontFamily: {
        sans: ["Vazirmatn", "var(--font-vazirmatn)", "Tahoma", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;

import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./modules/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          obsidian: "#070B1E",
          navy: "#0B1026",
          blue: "#1D4ED8",
          cyan: "#00D4FF",
          sky: "#38BDF8",
          purple: "#A855F7",
          magenta: "#D946EF",
          light: "#F0F9FF",
        },
      },
      backgroundImage: {
        "brand-gradient": "linear-gradient(135deg, #D946EF 0%, #7C3AED 45%, #00D4FF 100%)",
        "brand-dark-mesh":
          "radial-gradient(circle at 15% 20%, rgba(217, 70, 239, 0.20), transparent 45%), radial-gradient(circle at 85% 25%, rgba(0, 212, 255, 0.22), transparent 45%), linear-gradient(180deg, #070B1E 0%, #0B1026 60%, #070B1E 100%)",
      },
    },
  },
  plugins: [],
};

export default config;

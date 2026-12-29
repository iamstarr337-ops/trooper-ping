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
        background: "var(--background)",
        foreground: "var(--foreground)",
        "brand-teal": {
          DEFAULT: "rgb(var(--brand-teal-rgb) / <alpha-value>)",
          hover: "rgb(var(--brand-teal-hover-rgb) / <alpha-value>)",
          light: "rgb(var(--brand-teal-light-rgb) / <alpha-value>)",
        },
        "brand-magenta": {
          DEFAULT: "rgb(var(--brand-magenta-rgb) / <alpha-value>)",
          hover: "rgb(var(--brand-magenta-hover-rgb) / <alpha-value>)",
          light: "rgb(var(--brand-magenta-light-rgb) / <alpha-value>)",
        },
      },
    },
  },
  plugins: [],
};
export default config;

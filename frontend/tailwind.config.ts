import { palette } from "./lib/palette";
import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        "bg-base": palette.paper,
        "bg-surface": palette.surface,
        "bg-elevated": palette.tint,
        "bg-inset": palette.inset,
        "text-primary": palette.ink,
        "text-secondary": palette.secondary,
        "text-muted": palette.muted,
        brand: { DEFAULT: palette.accent, soft: palette.soft, ink: palette.pressed },
        "accent-conflict": palette.conflict,
        "accent-support": palette.accent,
        "accent-negative": palette.negative,
        "accent-neutral": palette.neutral,
        border: { DEFAULT: palette.border, strong: palette.borderStrong },
      },
      borderRadius: {
        sm: "4px",
        DEFAULT: "6px",
        lg: "16px",
      },
      fontSize: {
        "10": ["10px", { lineHeight: "14px" }],
        "11": ["11px", { lineHeight: "16px" }],
        "12": ["12px", { lineHeight: "18px" }],
        "13": ["13px", { lineHeight: "20px" }],
        "14": ["14px", { lineHeight: "22px" }],
        "15": ["15px", { lineHeight: "24px" }],
        "17": ["17px", { lineHeight: "26px" }],
        "20": ["20px", { lineHeight: "30px" }],
        "24": ["24px", { lineHeight: "34px" }],
        "28": ["28px", { lineHeight: "38px" }],
        "36": ["36px", { lineHeight: "46px" }],
      },
      fontWeight: {
        normal: "400",
        medium: "500",
      },
      fontFamily: {sans:["var(--font-ui)"]},
      letterSpacing: {
        label: "0.08em",  // 小标签用, 纯大写时增强可读性
      },
      // 极轻量的过渡, 不需要大弹性动效
      transitionTimingFunction: {
        precise: "cubic-bezier(0.4, 0, 0.2, 1)",
      },
    },
  },
  plugins: [],
};
export default config;

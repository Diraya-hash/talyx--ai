/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Linear-style zinc-based dark surfaces
        bg: {
          DEFAULT: "#08090B",     // page background — deeper than zinc-950
          surface: "#0E0F12",     // cards
          elevated: "#16181D",    // elevated cards / hover
          border: "#1F2228",      // hairline borders
          "border-strong": "#2A2D35",
        },
        fg: {
          DEFAULT: "#E8E9ED",     // primary text
          muted: "#9396A1",       // secondary
          subtle: "#5C5F69",      // tertiary
          dim: "#3A3D45",         // quaternary
        },
        // Indigo/violet primary accent
        accent: {
          DEFAULT: "#7C3AED",     // violet-600
          hover: "#8B5CF6",       // violet-500
          subtle: "#1B1530",      // violet bg tint
          ring: "#6D28D9",
          fg: "#EDE9FE",
        },
        // Status colors with dark-mode-tuned values
        success: {
          DEFAULT: "#10B981",
          subtle: "#0F2620",
          fg: "#6EE7B7",
        },
        warning: {
          DEFAULT: "#F59E0B",
          subtle: "#2A1F0A",
          fg: "#FCD34D",
        },
        danger: {
          DEFAULT: "#EF4444",
          subtle: "#2A1418",
          fg: "#FCA5A5",
        },
        info: {
          DEFAULT: "#3B82F6",
          subtle: "#0F1A2E",
          fg: "#93C5FD",
        },
      },
      fontFamily: {
        sans: [
          '"Geist"',
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "sans-serif",
        ],
        display: ['"Geist"', "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ['"Geist Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      letterSpacing: {
        tightest: "-0.03em",
        tighter: "-0.02em",
      },
      boxShadow: {
        card: "0 0 0 1px rgba(255,255,255,0.04), 0 1px 2px rgba(0,0,0,0.4)",
        elevated:
          "0 0 0 1px rgba(255,255,255,0.06), 0 4px 12px rgba(0,0,0,0.5), 0 16px 40px -8px rgba(0,0,0,0.4)",
        glow: "0 0 0 1px rgba(124,58,237,0.4), 0 0 24px rgba(124,58,237,0.18)",
        ring: "0 0 0 1px rgba(255,255,255,0.06)",
      },
      backgroundImage: {
        "grid-fade":
          "linear-gradient(to bottom, transparent, #08090B 80%), radial-gradient(ellipse at top, rgba(124,58,237,0.08), transparent 60%)",
        "ai-glow":
          "radial-gradient(ellipse at top right, rgba(124,58,237,0.16), transparent 60%)",
        "shimmer":
          "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.04) 50%, transparent 100%)",
      },
      animation: {
        "fade-up": "fadeUp 0.5s cubic-bezier(0.22, 1, 0.36, 1) both",
        "fade-in": "fadeIn 0.4s ease-out both",
        "shimmer": "shimmer 2.4s ease-in-out infinite",
        "pulse-soft": "pulseSoft 2.4s ease-in-out infinite",
      },
      keyframes: {
        fadeUp: {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        fadeIn: {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        pulseSoft: {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.5" },
        },
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

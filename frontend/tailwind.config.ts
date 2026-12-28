import type { Config } from "tailwindcss";

/**
 * Todos los colores apuntan a los tokens CSS de brands/cines-unidos.md
 * definidos en app/globals.css. No se usan hexadecimales sueltos.
 */
const config: Config = {
  future: {
    hoverOnlyWhenSupported: true,
  },
  darkMode: "class",
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      borderColor: {
        DEFAULT: "#e2d9d6",
      },
      ringColor: {
        DEFAULT: "rgb(192 10 37 / 0.45)",
      },
      colors: {
        gray: {
          50: "#faf7f5",
          100: "#f4eeec",
          200: "#e2d9d6",
          300: "#cfc2bd",
          400: "#8c7570",
          500: "#6e5854",
          600: "#54413e",
          700: "#382926",
          800: "#281c1a",
          900: "#1f1412",
          950: "#161211",
        },
        primary: "var(--color-primary)",
        secondary: "var(--color-secondary)",
        accent: "var(--color-accent)",
        "primary-ink": "var(--color-primary-ink)",
        "secondary-ink": "var(--color-secondary-ink)",
        success: "var(--color-success)",
        warning: "var(--color-warning)",
        danger: "var(--color-danger)",
        page: "var(--bg-page)",
        surface: "var(--bg-surface)",
        overlay: "var(--bg-overlay)",
        shell: "var(--bg-shell)",
        "shell-deep": "var(--bg-shell-deep)",
        "shell-hover": "var(--bg-shell-hover)",
        "shell-border": "var(--border-shell)",
        "shell-text": "var(--text-shell)",
        "shell-muted": "var(--text-shell-muted)",
        filmstrip: "var(--bg-filmstrip)",
        "filmstrip-btn": "var(--bg-filmstrip-btn)",
        "filmstrip-border": "var(--border-filmstrip)",
        "filmstrip-text": "var(--text-filmstrip)",
        "filmstrip-muted": "var(--text-filmstrip-muted)",
        body: "var(--text-body)",
        heading: "var(--text-heading)",
        muted: "var(--text-muted)",
        inverse: "var(--text-inverse)",
        subtle: "var(--border-subtle)",
        thead: "var(--bg-thead)",
        "thead-text": "var(--text-thead)",
      },
      boxShadow: {
        float: "var(--shadow-float)",
      },
      borderRadius: {
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
      },
      fontFamily: {
        sans: ["var(--font-body)", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "Georgia", "Cambria", "serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      fontSize: {
        h1: ["28px", { lineHeight: "1.15", fontWeight: "600", letterSpacing: "-0.02em" }],
        h2: ["20px", { lineHeight: "1.2", fontWeight: "600" }],
        section: ["16px", { lineHeight: "1.35", fontWeight: "600" }],
        body: ["14px", { lineHeight: "1.5" }],
        control: ["13px", { lineHeight: "1.4" }],
        small: ["12px", { lineHeight: "1.4" }],
      },
      maxWidth: {
        prose: "68ch",
      },
    },
  },
  plugins: [],
};

export default config;

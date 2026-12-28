import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Newsreader } from "next/font/google";
import type { ReactNode } from "react";

import { AuthProvider } from "@/context/AuthContext";
import { SedeProvider } from "@/context/SedeContext";
import { ThemeProvider } from "@/context/ThemeContext";

import "./globals.css";

const newsreader = Newsreader({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-display",
  display: "swap",
});

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-body",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://cines-unidos.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Cines Unidos Operaciones",
  description:
    "Plataforma operativa de Cines Unidos para control de 20 sedes, salas, mantenimiento CMMS, turnos, facturación y caramelería.",
  icons: {
    icon: "/favicon.svg",
  },
  openGraph: {
    type: "website",
    locale: "es_VE",
    url: "/",
    siteName: "Cines Unidos Operaciones",
    title: "Cines Unidos Operaciones — Control del Circuito",
    description:
      "Gestión centralizada de 20 sedes: incidencias de sala, mantenimiento CMMS, turnos, facturación y caramelería.",
    images: [
      {
        url: "/og-preview.png",
        width: 1200,
        height: 630,
        alt: "Cines Unidos Operaciones — Plataforma operativa del circuito de 20 sedes",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Cines Unidos Operaciones",
    description:
      "Gestión centralizada de 20 sedes: incidencias de sala, mantenimiento CMMS, turnos, facturación y caramelería.",
    images: ["/og-preview.png"],
  },
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("cu_theme");if(t==="dark"||(!t&&window.matchMedia("(prefers-color-scheme: dark)").matches)){document.documentElement.classList.add("dark");}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="es"
      suppressHydrationWarning
      className={`${newsreader.variable} ${ibmPlexSans.variable} ${ibmPlexMono.variable}`}
    >
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen font-sans">
        <ThemeProvider>
          <AuthProvider>
            <SedeProvider>{children}</SedeProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}

---
client: Cines Unidos
slug: cines-unidos
website: https://www.cinesunidos.com/?city=caracas
updated: 2026-12-01
source: Sitio web oficial (cinesunidos.com) + logos locales del proyecto
---

# Identidad de Marca — Cines Unidos

## 1. Paleta de Colores (Tokens `:root`)

Extraída de `https://www.cinesunidos.com/?city=caracas` (Tailwind / shadcn, `colorScheme: light`) y de los activos de rebranding 2026 en la carpeta del proyecto (`images.png`, `images (1).png`, `images (2).png`, `images.jpg`).

```css
:root {
  --color-primary: #C00A25;      /* Rojo Cines Unidos oficial (web y botones primarios) */
  --color-secondary: #4A1520;    /* Burdeos cinematográfico oscuro (rebranding 2026, cabeceras y thead) */
  --color-accent: #E4002B;       /* Carmesí vibrante del isotipo (solo bordes, íconos o fondos con texto blanco) */
  --color-success: #15803D;      /* Verde accesible (>5:1 sobre blanco) */
  --color-warning: #B45309;      /* Ámbar oscuro accesible (>5:1 sobre blanco) */
  --color-danger: #991B1B;       /* Rojo crítico diferenciado del rojo de marca */

  --bg-page: #FBFCFC;            /* Fondo principal de cinesunidos.com */
  --bg-surface: #FFFFFF;         /* Superficie de tarjetas, tablas y contenedores */
  --text-body: #1E293B;          /* Texto principal (>12:1 sobre #FFFFFF) */
  --text-heading: #0F172A;       /* Títulos y cifras KPI */
  --text-inverse: #FFFFFF;       /* Texto sobre --color-primary y --color-secondary */
  --border-subtle: #D0D5DD;      /* Bordes de inputs, tarjetas y divisores (cinesunidos.com) */

  --radius-sm: 6px;              /* Radio base de botones y controles en cinesunidos.com */
  --radius-md: 10px;
  --radius-lg: 12px;             /* Tope máximo para informes ejecutivos */

  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 24px;
  --space-6: 32px;

  --font-sans: 'Plus Jakarta Sans', 'Inter', ui-sans-serif, system-ui, sans-serif;
  --font-heading: 'Plus Jakarta Sans', 'Inter', ui-sans-serif, system-ui, sans-serif;
  --fs-h1: 28px;
  --fs-h2: 20px;
  --fs-body: 14px;
  --fs-small: 12px;
}
```

### Reglas de Contraste y Uso del Color
- `--color-primary` (`#C00A25`) sobre `#FFFFFF` tiene contraste ~6.15:1 (apto para texto grande, enlaces y botones sólidos con texto `#FFFFFF`).
- `--color-accent` (`#E4002B`) se reserva para el borde inferior de cabecera (`3px solid var(--color-accent)`), íconos o fondos con texto `#FFFFFF`; **no usar como texto sobre fondo claro**.
- `--color-secondary` (`#4A1520`) se usa en cabeceras ejecutivas, `thead` de tablas y barras de navegación oscuras.

## 2. Tipografía
- **Familia:** `Plus Jakarta Sans` o `Inter` (respaldo `ui-sans-serif, system-ui, sans-serif`, fiel al carácter geométrico redondeado del logotipo y al stack de `cinesunidos.com`).
- **Pesos:** `400` cuerpo, `600` subtítulos/etiquetas, `700` títulos y cifras KPI (`font-variant-numeric: tabular-nums`).

## 3. Logotipos y Activos
- **Web oficial (SVG):**
  - Horizontal color: `https://www.cinesunidos.com/brand/logo-horizontal.svg`
  - Horizontal blanco (para fondos `#4A1520` o `#C00A25`): `https://www.cinesunidos.com/brand/logo-horizontal-blanco.svg`
  - Favicon / Isotipo: `https://www.cinesunidos.com/icon.svg`
- **Archivos locales en el proyecto:**
  - `images.png` — Isotipo "1" + wordmark apilado en rojo sobre fondo blanco (documentos claros, portadas).
  - `images (1).png` — Versión Rebranding 2026: rojo carmesí sobre fondo burdeos `#4A1520` (cabeceras oscuras, presentaciones).
  - `images (2).png` — Logo horizontal blanco sobre bloque rojo `#C00A25` (cintillos, banners, cabeceras de sistema).
  - `images.jpg` — Fondo rojo con patrón diagonal tipográfico y logo blanco (pantallas de carga / splash móvil, no usar en informes ejecutivos).

## 4. Rasgos de Estilo y UX/UI
- **Personalidad:** Entretenimiento cinematográfico moderno, directo, energético (`bold`, `high-energy`), orientado al consumidor masivo.
- **Estilo visual:** Fondo claro limpio (`#FBFCFC`), tarjetas blancas con borde `#D0D5DD` y radio `6px`, acentos precisos en rojo `#C00A25` y autoridad en burdeos `#4A1520`.
- **Restricciones:** Sin gradientes decorativos en informes ni dashboards administrativos; sin sombras difusas; sin emojis en UI corporativa.

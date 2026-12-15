import { formatCoberturaTurno, ROL_LABEL } from "@/lib/format";
import type { Empleado, Sede, Turno } from "@/types";

export interface DiaSemana {
  iso: string;
  labelCorto: string;
  labelCompleto: string;
  fecha: Date;
}

export interface LayoutAutomaticoHorario {
  densidad: "compacta" | "normal" | "comoda";
  fontSizePx: number;
  cellPadY: number;
  cellPadX: number;
  chipPadY: number;
  chipPadX: number;
  colEmpPct: number;
  colTotalPx: number;
  colDiasPct: number[];
}

export function escapeHtml(texto: string): string {
  return texto
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function formatHoraLocal(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "--:--";
  return dt.toLocaleTimeString("es-VE", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function duracionHoras(turno: Turno): number {
  const diff = new Date(turno.fecha_fin).getTime() - new Date(turno.fecha_inicio).getTime();
  return diff > 0 ? diff / 3_600_000 : 0;
}

export function toLocalDateKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Calcula automáticamente el espaciado vertical y los anchos proporcionales de cada columna
 * en función de los empleados y del contenido real de cada día para evitar texto entrecortado
 * y eliminar espacios vacíos exagerados al imprimir o visualizar.
 */
export function calcularLayoutHorario(params: {
  dias: DiaSemana[];
  empleados: Empleado[];
  turnos: Turno[];
  salaPorId: Map<number, string>;
}): LayoutAutomaticoHorario {
  const { dias, empleados, turnos, salaPorId } = params;
  const activos = turnos.filter((t) => t.estado !== "cancelado");

  const maxNombreLen = empleados.reduce((max, e) => Math.max(max, e.nombre.length), 14);
  const colEmpPct = Math.min(18, Math.max(14, 10.5 + maxNombreLen * 0.24));
  const espacioDiasPct = 100 - colEmpPct;

  const pesoPorDia = dias.map(() => 1.0);
  const turnosPorCelda = new Map<string, number>();

  for (const t of activos) {
    const dayKey = toLocalDateKey(t.fecha_inicio);
    const diaIdx = dias.findIndex((d) => d.iso === dayKey);
    if (diaIdx === -1) continue;

    const cob = formatCoberturaTurno(t, salaPorId);
    const pesoTexto = Math.min(2.6, 1.35 + cob.completo.length / 36);
    const actual = pesoPorDia[diaIdx] ?? 1.0;
    pesoPorDia[diaIdx] = Math.max(actual, pesoTexto);

    const cellKey = `${t.empleado_id}_${dayKey}`;
    turnosPorCelda.set(cellKey, (turnosPorCelda.get(cellKey) ?? 0) + 1);
  }

  const sumaPesos = pesoPorDia.reduce((acc, p) => acc + p, 0) || 7;
  const colDiasPct = pesoPorDia.map((p) => Number(((p / sumaPesos) * espacioDiasPct).toFixed(2)));

  const maxTurnosCelda = Array.from(turnosPorCelda.values()).reduce((a, b) => Math.max(a, b), 1);
  const cargaVertical = empleados.length * (maxTurnosCelda > 1 ? 1.35 : 1);

  // Ancho exacto para "Total Horas" y cifras hasta centenas ("999.0 h") sin desperdiciar espacio
  const calcTotalPx = (fs: number) => Math.ceil(fs * 6.4) + 10;

  if (cargaVertical >= 14) {
    return {
      densidad: "compacta",
      fontSizePx: 9.5,
      cellPadY: 3,
      cellPadX: 4,
      chipPadY: 2,
      chipPadX: 4,
      colEmpPct: Number(colEmpPct.toFixed(2)),
      colTotalPx: calcTotalPx(9.5),
      colDiasPct,
    };
  }
  if (cargaVertical >= 7) {
    return {
      densidad: "normal",
      fontSizePx: 10.5,
      cellPadY: 4,
      cellPadX: 5,
      chipPadY: 3,
      chipPadX: 5,
      colEmpPct: Number(colEmpPct.toFixed(2)),
      colTotalPx: calcTotalPx(10.5),
      colDiasPct,
    };
  }
  return {
    densidad: "comoda",
    fontSizePx: 11,
    cellPadY: 5,
    cellPadX: 6,
    chipPadY: 3,
    chipPadX: 6,
    colEmpPct: Number(colEmpPct.toFixed(2)),
    colTotalPx: calcTotalPx(11),
    colDiasPct,
  };
}

export function abrirImpresionCartelera(params: {
  sede: Sede | null;
  dias: DiaSemana[];
  empleados: Empleado[];
  turnos: Turno[];
  salaPorId: Map<number, string>;
  generadoPor: string;
}): void {
  const { sede, dias, empleados, turnos, salaPorId, generadoPor } = params;
  const activos = turnos.filter((t) => t.estado !== "cancelado");
  const layout = calcularLayoutHorario({ dias, empleados, turnos: activos, salaPorId });

  const porEmpDia = new Map<string, Turno[]>();
  const horasPorEmp = new Map<number, number>();
  const conteoPorDia = new Map<string, number>();

  for (const t of activos) {
    const dayKey = toLocalDateKey(t.fecha_inicio);
    const key = `${t.empleado_id}_${dayKey}`;
    const lista = porEmpDia.get(key) ?? [];
    lista.push(t);
    porEmpDia.set(key, lista);
    horasPorEmp.set(t.empleado_id, (horasPorEmp.get(t.empleado_id) ?? 0) + duracionHoras(t));
    conteoPorDia.set(dayKey, (conteoPorDia.get(dayKey) ?? 0) + 1);
  }

  const tituloSede = sede ? `${sede.nombre} (${sede.ciudad})` : "Todas las sedes";
  const primero = dias[0];
  const ultimo = dias[6];
  const rangoSemana =
    primero && ultimo ? `${primero.labelCompleto} al ${ultimo.labelCompleto}` : "";
  const hoyFmt = new Intl.DateTimeFormat("es-VE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date());

  const totalHorasSemana = Array.from(horasPorEmp.values()).reduce((a, b) => a + b, 0);

  const filasHtml = empleados
    .map((emp) => {
      const horas = horasPorEmp.get(emp.id) ?? 0;
      const celdas = dias
        .map((dia) => {
          const items = porEmpDia.get(`${emp.id}_${dia.iso}`) ?? [];
          if (items.length === 0) {
            return `<td class="celda-libre">Libre</td>`;
          }
          const contenido = items
            .map((t) => {
              const ini = formatHoraLocal(t.fecha_inicio);
              const fin = formatHoraLocal(t.fecha_fin);
              const cob = formatCoberturaTurno(t, salaPorId);
              return `<div class="chip-turno"><strong>${escapeHtml(ini)}–${escapeHtml(fin)}</strong><span>${escapeHtml(cob.completo)}</span></div>`;
            })
            .join("");
          return `<td>${contenido}</td>`;
        })
        .join("");

      return `
        <tr>
          <td class="col-emp">
            <strong>${escapeHtml(emp.nombre)}</strong>
            <span class="sub">${escapeHtml(ROL_LABEL[emp.rol])}</span>
          </td>
          ${celdas}
          <td class="col-horas">${horas.toFixed(1)} h</td>
        </tr>
      `;
    })
    .join("");

  const pieCobertura = dias
    .map((dia) => `<td class="col-cobertura">${conteoPorDia.get(dia.iso) ?? 0}</td>`)
    .join("");

  const colgroupHtml = `
    <colgroup>
      <col style="width: calc((100% - ${layout.colTotalPx}px) * ${(layout.colEmpPct / 100).toFixed(4)});" />
      ${layout.colDiasPct
        .map(
          (w) =>
            `<col style="width: calc((100% - ${layout.colTotalPx}px) * ${(w / 100).toFixed(4)});" />`,
        )
        .join("")}
      <col style="width: ${layout.colTotalPx}px;" />
    </colgroup>
  `;

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Cartelera de Horarios — Cines Unidos · ${escapeHtml(tituloSede)}</title>
  <style>
    :root {
      --color-primary: #C00A25;
      --color-secondary: #4A1520;
      --color-accent: #E4002B;
      --bg-page: #FBFCFC;
      --bg-surface: #FFFFFF;
      --text-body: #344054;
      --text-heading: #101828;
      --text-inverse: #FFFFFF;
      --border-subtle: #D0D5DD;
    }
    * { box-sizing: border-box; }
    html, body {
      width: 100%;
      margin: 0;
      padding: 0;
    }
    body {
      padding: 12px 16px;
      background: var(--bg-page);
      color: var(--text-body);
      font-family: "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif;
      font-size: ${layout.fontSizePx}px;
      line-height: 1.3;
      print-color-adjust: exact;
      -webkit-print-color-adjust: exact;
    }
    .sheet {
      width: 100%;
      max-width: 100%;
    }
    header {
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-bottom: 3px solid var(--color-accent);
      border-radius: 6px;
      padding: 10px 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 8px;
    }
    .header-left {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    .brand-lockup {
      display: flex;
      align-items: center;
      gap: 8px;
      padding-right: 12px;
      border-right: 1px solid var(--border-subtle);
      flex-shrink: 0;
    }
    .brand-logo {
      width: 34px;
      height: 34px;
      flex-shrink: 0;
    }
    .brand-text {
      display: flex;
      flex-direction: column;
      line-height: 1.08;
    }
    .brand-name {
      font-size: 14px;
      font-weight: 800;
      color: var(--text-heading);
      letter-spacing: -0.01em;
    }
    .brand-sub {
      margin-top: 2px;
      font-size: 8.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.11em;
      color: var(--color-primary);
    }
    .title-block { min-width: 0; }
    h1 {
      margin: 0;
      font-size: 14.5px;
      font-weight: 700;
      color: var(--text-heading);
      line-height: 1.15;
    }
    .meta {
      margin-top: 2px;
      font-size: 10px;
      color: var(--text-body);
    }
    .header-badge {
      flex-shrink: 0;
      text-align: right;
      font-size: 9.5px;
      color: var(--text-body);
    }
    .header-badge strong {
      display: block;
      font-size: 10.5px;
      color: var(--color-secondary);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
      margin-bottom: 8px;
    }
    .kpi {
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 5px;
      padding: 5px 10px;
    }
    .kpi span {
      display: block;
      font-size: 9px;
      text-transform: uppercase;
      font-weight: 700;
      letter-spacing: 0.03em;
      color: var(--text-body);
    }
    .kpi strong {
      display: block;
      margin-top: 1px;
      font-size: 13.5px;
      color: var(--text-heading);
      font-variant-numeric: tabular-nums;
    }
    table {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
    }
    thead { display: table-header-group; }
    th {
      background: var(--color-secondary);
      color: var(--text-inverse);
      padding: 6px ${layout.cellPadX}px;
      text-align: left;
      font-size: ${Math.max(9.5, layout.fontSizePx - 0.5)}px;
      font-weight: 700;
      white-space: nowrap;
      border-right: 1px solid rgba(255,255,255,0.16);
    }
    th:last-child {
      border-right: none;
      text-align: right;
      padding-left: 4px;
      padding-right: 6px;
    }
    td {
      border: 1px solid var(--border-subtle);
      padding: ${layout.cellPadY}px ${layout.cellPadX}px;
      vertical-align: middle;
      overflow-wrap: break-word;
      word-break: normal;
    }
    tr { break-inside: avoid; }
    .col-emp { vertical-align: middle; }
    .col-emp strong {
      display: block;
      font-size: ${layout.fontSizePx}px;
      color: var(--text-heading);
      line-height: 1.2;
    }
    .col-emp .sub {
      display: block;
      margin-top: 1px;
      font-size: ${Math.max(8.5, layout.fontSizePx - 1.2)}px;
      color: var(--text-body);
    }
    .celda-libre {
      color: #98A2B3;
      text-align: center;
      vertical-align: middle;
      font-size: ${Math.max(8.5, layout.fontSizePx - 1)}px;
      background: var(--bg-page);
    }
    .chip-turno {
      border-left: 3px solid var(--color-primary);
      background: var(--bg-page);
      padding: ${layout.chipPadY}px ${layout.chipPadX}px;
      border-radius: 3px;
      margin-bottom: 3px;
    }
    .chip-turno:last-child { margin-bottom: 0; }
    .chip-turno strong {
      display: block;
      font-size: ${Math.max(9.5, layout.fontSizePx - 0.3)}px;
      color: var(--text-heading);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .chip-turno span {
      display: block;
      margin-top: 1px;
      font-size: ${Math.max(8.5, layout.fontSizePx - 1)}px;
      color: var(--text-body);
      line-height: 1.22;
    }
    .col-horas {
      text-align: right;
      padding-left: 4px;
      padding-right: 6px;
      font-weight: 700;
      font-size: ${layout.fontSizePx}px;
      font-variant-numeric: tabular-nums;
      color: var(--text-heading);
      white-space: nowrap;
      vertical-align: middle;
    }
    tfoot td {
      background: #F4F5F7;
      font-weight: 700;
      color: var(--text-heading);
      padding-top: 5px;
      padding-bottom: 5px;
    }
    .col-cobertura {
      text-align: center;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    footer {
      margin-top: 10px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 9px;
      color: var(--text-body);
    }
    .no-print {
      margin-bottom: 8px;
      text-align: right;
    }
    .btn-print {
      background: var(--color-primary);
      color: var(--text-inverse);
      border: none;
      padding: 7px 14px;
      border-radius: 6px;
      font-weight: 600;
      font-size: 12px;
      cursor: pointer;
    }
    @media print {
      @page { size: A4 landscape; margin: 8mm; }
      body { padding: 0; background: #FFFFFF; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="no-print">
      <button class="btn-print" onclick="window.print()">Imprimir / Guardar PDF</button>
    </div>
    <header>
      <div class="header-left">
        <div class="brand-lockup">
          <svg class="brand-logo" xmlns="http://www.w3.org/2000/svg" viewBox="86.32 88.29 567.18 567.18" role="img" aria-label="Cines Unidos">
            <path fill="#C00A25" d="M369.91,138.3c31.55,0,62.14,6.17,90.9,18.33,27.81,11.76,52.79,28.61,74.26,50.08,21.47,21.47,38.32,46.45,50.08,74.26,12.17,28.76,18.33,59.35,18.33,90.9s-6.17,62.14-18.33,90.9c-11.76,27.81-28.61,52.79-50.08,74.26-21.47,21.47-46.45,38.32-74.26,50.08-28.76,12.17-59.35,18.33-90.9,18.33s-62.14-6.17-90.9-18.33c-27.81-11.76-52.79-28.61-74.26-50.08-21.47-21.47-38.32-46.45-50.08-74.26-12.17-28.76-18.33-59.35-18.33-90.9s6.17-62.14,18.33-90.9c11.76-27.81,28.61-52.79,50.08-74.26,21.47-21.47,46.45-38.32,74.26-50.08,28.76-12.17,59.35-18.33,90.9-18.33M369.91,88.29c-156.62,0-283.59,126.97-283.59,283.59s126.97,283.59,283.59,283.59,283.59-126.97,283.59-283.59S526.53,88.29,369.91,88.29h0Z"/>
            <path fill="#C00A25" d="M338.54,525.08v-234.76l-66.48,20.67v-63.52l148.5-49.71v327.32h-82.01Z"/>
          </svg>
          <div class="brand-text">
            <span class="brand-name">Cines Unidos</span>
            <span class="brand-sub">Operaciones · RRHH</span>
          </div>
        </div>
        <div class="title-block">
          <h1>Cartelera Semanal de Horarios · ${escapeHtml(tituloSede)}</h1>
          <div class="meta">Semana: ${escapeHtml(rangoSemana)} · Emitido: ${escapeHtml(hoyFmt)} · Responsable: ${escapeHtml(generadoPor)}</div>
        </div>
      </div>
      <div class="header-badge">
        <strong>Documento oficial</strong>
        <span>Planificación semanal</span>
      </div>
    </header>
    <section class="kpis">
      <div class="kpi"><span>Sede</span><strong>${escapeHtml(sede ? sede.nombre : "Todas")}</strong></div>
      <div class="kpi"><span>Personal listado</span><strong>${empleados.length}</strong></div>
      <div class="kpi"><span>Turnos activos</span><strong>${activos.length}</strong></div>
      <div class="kpi"><span>Total Horas</span><strong>${totalHorasSemana.toFixed(1)} h</strong></div>
    </section>
    <table>
      ${colgroupHtml}
      <thead>
        <tr>
          <th>Empleado / Rol</th>
          ${dias.map((d) => `<th>${escapeHtml(d.labelCorto)}</th>`).join("")}
          <th>Total Horas</th>
        </tr>
      </thead>
      <tbody>
        ${filasHtml || `<tr><td colspan="9" style="text-align:center;padding:12px">Sin personal asignado para este filtro.</td></tr>`}
      </tbody>
      <tfoot>
        <tr>
          <td>Turnos por día</td>
          ${pieCobertura}
          <td class="col-horas">${totalHorasSemana.toFixed(1)} h</td>
        </tr>
      </tfoot>
    </table>
    <footer>
      <span>Estándar Visual Ejecutivo v2.0 — Cines Unidos Operaciones &amp; RRHH</span>
      <span>Firma Gerencia / RRHH: ___________________________</span>
    </footer>
  </div>
</body>
</html>`;

  const win = window.open("", "_blank", "width=1280,height=840");
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
}

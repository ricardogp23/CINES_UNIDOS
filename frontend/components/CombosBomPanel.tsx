"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";

import { AnimatedNumber } from "@/components/AnimatedNumber";
import { CinesLoaderOverlay } from "@/components/CinesLoaderOverlay";
import { CinesSuccessOverlay } from "@/components/CinesSuccessOverlay";
import { Modal } from "@/components/Modal";
import {
  ExportPairButtons,
  InlineAlertBanner,
  MetricSummaryBand,
} from "@/components/ModuloUI";
import { api, errorMessage } from "@/lib/api";
import type {
  AlmacenOrigenBOM,
  ComboReceta,
  CombosResumen,
  ModoComboInventario,
  Sede,
} from "@/types";

interface LineaComponenteDraft {
  producto_insumo_id: number;
  cantidad_insumo: string;
  almacen_origen_tipo: AlmacenOrigenBOM;
}

const ALMACEN_BOM_LABEL: Record<AlmacenOrigenBOM, string> = {
  carameleria: "Barra Caramelería",
  cuarto_frio: "Cuarto Frío",
  deposito: "Depósito Principal",
};

function fmtUsd(v: number | string | null | undefined): string {
  return `$${Number(v ?? 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtBs(v: number | string | null | undefined): string {
  return `Bs. ${Number(v ?? 0).toLocaleString("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function badgeStyle(colorToken: string): CSSProperties {
  return {
    color: colorToken,
    backgroundColor: `color-mix(in srgb, ${colorToken} 12%, transparent)`,
    borderColor: `color-mix(in srgb, ${colorToken} 32%, transparent)`,
  };
}

export function CombosBomPanel({
  cineId,
  sedes,
  puedeEditar,
  onInventoryChanged,
}: {
  cineId: number | null;
  sedes: Sede[];
  puedeEditar: boolean;
  onInventoryChanged?: () => void;
}) {
  const [resumen, setResumen] = useState<CombosResumen | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportando, setExportando] = useState<"pdf" | "excel" | null>(null);
  const [exito, setExito] = useState<{ title: string; detail?: string } | null>(null);

  // Modal crear / editar receta BOM
  const [modalOpen, setModalOpen] = useState(false);
  const [editCombo, setEditCombo] = useState<ComboReceta | null>(null);
  const [fNombre, setFNombre] = useState("");
  const [fDesc, setFDesc] = useState("");
  const [fPrecio, setFPrecio] = useState("12.00");
  const [fModo, setFModo] = useState<ModoComboInventario>("kit_virtual");
  const [fStockCupo, setFStockCupo] = useState("20");
  const [fReplicar, setFReplicar] = useState(true);
  const [fLineas, setFLineas] = useState<LineaComponenteDraft[]>([]);
  const [guardando, setGuardando] = useState(false);

  // Modal vender combo POS 261
  const [comboVenta, setComboVenta] = useState<ComboReceta | null>(null);
  const [ventaQty, setVentaQty] = useState("1");
  const [ventaRef, setVentaRef] = useState("");
  const [vendiendo, setVendiendo] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const data = await api.obtenerResumenCombos({ cineId, q: busqueda || undefined });
      setResumen(data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [cineId, busqueda]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const unitarioById = useMemo(() => {
    const map = new Map<number, (CombosResumen["productos_unitarios"])[number]>();
    for (const u of resumen?.productos_unitarios ?? []) {
      map.set(u.id, u);
    }
    return map;
  }, [resumen?.productos_unitarios]);

  const simulacionCosteo = useMemo(() => {
    const pvp = Math.max(0, Number(fPrecio) || 0);
    const pvpSinIva = pvp / 1.16;
    let costoBom = 0;
    let sumaPvp = 0;
    for (const ln of fLineas) {
      const u = unitarioById.get(ln.producto_insumo_id);
      const qty = Math.max(0, Number(ln.cantidad_insumo) || 0);
      if (!u || qty <= 0) continue;
      costoBom += Number(u.costo_erp_usd) * qty;
      sumaPvp += Number(u.precio_usd) * qty;
    }
    const margenUsd = pvpSinIva - costoBom;
    const margenPct = pvpSinIva > 0 ? (margenUsd / pvpSinIva) * 100 : 0;
    const foodCostPct = pvpSinIva > 0 ? (costoBom / pvpSinIva) * 100 : 0;
    const ahorroUsd = Math.max(0, sumaPvp - pvp);
    const ahorroPct = sumaPvp > 0 ? (ahorroUsd / sumaPvp) * 100 : 0;
    return { pvpSinIva, costoBom, sumaPvp, margenUsd, margenPct, foodCostPct, ahorroUsd, ahorroPct };
  }, [fPrecio, fLineas, unitarioById]);

  function abrirCrearCombo() {
    const u0 = resumen?.productos_unitarios[0];
    const u1 = resumen?.productos_unitarios[1];
    setEditCombo(null);
    setFNombre("");
    setFDesc("");
    setFPrecio("12.50");
    setFModo("kit_virtual");
    setFStockCupo("25");
    setFReplicar(true);
    setFLineas(
      [u0, u1]
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .map((u) => ({
          producto_insumo_id: u.id,
          cantidad_insumo: "1",
          almacen_origen_tipo:
            u.categoria === "comida" || u.categoria === "salado" ? "cuarto_frio" : "carameleria",
        })),
    );
    setModalOpen(true);
  }

  function abrirEditarReceta(cb: ComboReceta) {
    setEditCombo(cb);
    setFNombre(cb.nombre);
    setFDesc(cb.descripcion ?? "");
    setFPrecio(String(Number(cb.precio_usd).toFixed(2)));
    setFModo(cb.modo_combo_inventario);
    setFStockCupo(String(cb.stock_actual));
    setFReplicar(false);
    if (cb.componentes.length > 0) {
      setFLineas(
        cb.componentes.map((cp) => ({
          producto_insumo_id: cp.producto_insumo_id,
          cantidad_insumo: String(Number(cp.cantidad_insumo)),
          almacen_origen_tipo: (cp.almacen_origen_tipo as AlmacenOrigenBOM) || "carameleria",
        })),
      );
    } else {
      const u0 = resumen?.productos_unitarios[0];
      setFLineas(
        u0
          ? [{ producto_insumo_id: u0.id, cantidad_insumo: "1", almacen_origen_tipo: "carameleria" }]
          : [],
      );
    }
    setModalOpen(true);
  }

  function agregarComponente() {
    const usado = new Set(fLineas.map((l) => l.producto_insumo_id));
    const sig =
      (resumen?.productos_unitarios ?? []).find((u) => !usado.has(u.id)) ??
      resumen?.productos_unitarios[0];
    if (!sig) return;
    setFLineas((prev) => [
      ...prev,
      {
        producto_insumo_id: sig.id,
        cantidad_insumo: "1",
        almacen_origen_tipo:
          sig.categoria === "comida" || sig.categoria === "salado" ? "cuarto_frio" : "carameleria",
      },
    ]);
  }

  function actualizarLinea(idx: number, patch: Partial<LineaComponenteDraft>) {
    setFLineas((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  }

  function eliminarLinea(idx: number) {
    setFLineas((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  }

  async function handleGuardarCombo(e: FormEvent) {
    e.preventDefault();
    const compsValidos = fLineas
      .filter((l) => l.producto_insumo_id > 0 && Number(l.cantidad_insumo) > 0)
      .map((l) => ({
        producto_insumo_id: l.producto_insumo_id,
        cantidad_insumo: Number(l.cantidad_insumo),
        almacen_origen_tipo: l.almacen_origen_tipo,
      }));
    if (compsValidos.length === 0) {
      setError("Agregue al menos un producto unitario componente a la receta del combo.");
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      if (editCombo) {
        const upd = await api.guardarRecetaCombo(editCombo.producto_id, {
          modo_combo_inventario: fModo,
          precio_usd: Number(fPrecio) || undefined,
          stock_actual: fModo === "cupo_y_componentes" ? Math.max(0, Number(fStockCupo) || 0) : undefined,
          replicar_todas_sedes: fReplicar,
          componentes: compsValidos,
        });
        setModalOpen(false);
        setExito({
          title: "Receta BOM actualizada",
          detail: `${upd.nombre} · Costo BOM ${fmtUsd(upd.costo_bom_usd)} · Food Cost ${Number(upd.food_cost_pct).toFixed(1)}%${fReplicar ? " (replicado en red)" : ""}`,
        });
      } else {
        const targetCineId = cineId ?? resumen?.sede_referencia_id ?? sedes[0]?.id ?? 0;
        if (!targetCineId || !fNombre.trim()) return;
        const created = await api.crearComboConReceta({
          cine_id: targetCineId,
          nombre: fNombre.trim(),
          descripcion: fDesc.trim() || null,
          precio_usd: Number(fPrecio) || 10,
          modo_combo_inventario: fModo,
          stock_actual: fModo === "cupo_y_componentes" ? Math.max(0, Number(fStockCupo) || 0) : 0,
          replicar_todas_sedes: fReplicar,
          componentes: compsValidos,
        });
        setModalOpen(false);
        setExito({
          title: "Combo con receta BOM creado",
          detail: `${created.nombre} · Costo ${fmtUsd(created.costo_bom_usd)} · Margen ${Number(created.margen_bruto_pct).toFixed(1)}%`,
        });
      }
      await cargar();
      onInventoryChanged?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardando(false);
    }
  }

  async function handleVenderPos(e: FormEvent) {
    e.preventDefault();
    if (!comboVenta) return;
    setVendiendo(true);
    setError(null);
    try {
      const res = await api.venderComboPos261(comboVenta.producto_id, {
        cantidad: Math.max(1, Number(ventaQty) || 1),
        referencia_externa: ventaRef.trim() || null,
      });
      setComboVenta(null);
      setVentaQty("1");
      setVentaRef("");
      setExito({
        title: `Venta POS 261 registrada (${res.correlativo})`,
        detail: `${res.cantidad_combos}× ${res.combo_nombre} → ${res.componentes_rebajados.join(" · ")}${res.cupo_combo_restante !== null ? ` · Cupo restante: ${res.cupo_combo_restante}` : ""}`,
      });
      await cargar();
      onInventoryChanged?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setVendiendo(false);
    }
  }

  async function handleExport(formato: "pdf" | "excel") {
    setExportando(formato);
    setError(null);
    try {
      await api.descargarArchivoModulo(
        `/combos/reportes/${formato}`,
        { cine_id: cineId },
        formato === "pdf" ? "Combos_Recetas_BOM.pdf" : "Combos_Recetas_BOM.xlsx",
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExportando(null);
    }
  }

  return (
    <div className="space-y-5">
      <CinesLoaderOverlay visible={cargando && !resumen} label="Calculando recetas BOM y costos de combos…" />
      <CinesSuccessOverlay
        visible={exito !== null}
        title={exito?.title ?? ""}
        detail={exito?.detail}
        subtitle="Ingeniería de Menú BOM · Cines Unidos"
        onComplete={() => setExito(null)}
      />

      {error && <InlineAlertBanner message={error} />}

      {resumen && (
        <MetricSummaryBand
          ariaLabel="Indicadores de combos y recetas BOM"
          items={[
            {
              label: "Combos con Receta BOM",
              value: `${resumen.combos_con_receta}/${resumen.total_combos}`,
              subLeft: `Base: ${resumen.sede_referencia_nombre}`,
              subRight: `${resumen.combos_sin_receta} sin receta`,
              tone: "primary",
            },
            {
              label: "Food Cost Promedio",
              value: <AnimatedNumber value={Number(resumen.food_cost_promedio_pct)} format="percent1" duration={520} />,
              subLeft: "Costo BOM / PVP sin IVA 16%",
              tone: Number(resumen.food_cost_promedio_pct) <= 38 ? "success" : "warning",
            },
            {
              label: "Margen Bruto Promedio",
              value: <AnimatedNumber value={Number(resumen.margen_promedio_pct)} format="percent1" duration={520} />,
              subLeft: "Contribución sobre venta neta",
              tone: "success",
            },
            {
              label: "Bloqueados por Stock",
              value: <AnimatedNumber value={resumen.combos_bloqueados_stock} format="int" duration={500} />,
              subLeft: "Sin stock armable en algún componente",
              tone: resumen.combos_bloqueados_stock > 0 ? "danger" : "success",
            },
          ]}
        />
      )}

      {/* Barra de búsqueda + acciones BOM */}
      <div className="flex flex-col gap-3 rounded-[10px] border border-subtle bg-surface p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar combo por nombre…"
            className="h-9 min-w-[220px] flex-1 rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading placeholder:text-muted focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60 sm:max-w-xs"
          />
          {resumen && (
            <span className="text-[12px] text-muted">
              Sede de cálculo: <strong className="text-heading">{resumen.sede_referencia_nombre}</strong> · Tasa BCV{" "}
              <strong className="tabular-nums text-heading">Bs. {Number(resumen.tasa_bcv_vigente).toFixed(2)}</strong>
            </span>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <ExportPairButtons exportando={exportando} onExport={(f) => void handleExport(f)} />
          {puedeEditar && (
            <button
              type="button"
              onClick={abrirCrearCombo}
              className="press-tactile h-10 rounded-[8px] bg-primary px-4 text-[13px] font-semibold text-inverse transition-colors duration-150 hover:bg-secondary"
            >
              + Nuevo Combo BOM
            </button>
          )}
        </div>
      </div>

      {/* Tabla principal de Combos y Costeo */}
      <section className="overflow-hidden rounded-[12px] border border-subtle bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse text-left text-[12.5px]">
            <thead className="sticky top-0 z-10 border-b border-subtle bg-thead text-small font-medium text-thead-text">
              <tr>
                <th className="px-4 py-2.5">Combo / Modo Inventario</th>
                <th className="px-3.5 py-2.5">Receta (Productos Componentes)</th>
                <th className="px-3.5 py-2.5 text-right">PVP (IVA)</th>
                <th className="px-3.5 py-2.5 text-right">Costo BOM</th>
                <th className="px-3.5 py-2.5 text-right">Margen / FC</th>
                <th className="px-3.5 py-2.5 text-right">Stock Armable</th>
                <th className="px-4 py-2.5 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle tabular-nums">
              {!resumen || resumen.combos.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-muted">
                    No se encontraron combos en esta sede. Cree un nuevo combo con receta para calcular costos.
                  </td>
                </tr>
              ) : (
                resumen.combos.map((cb) => {
                  const esCupo = cb.modo_combo_inventario === "cupo_y_componentes";
                  const fcColor =
                    Number(cb.food_cost_pct) <= 32
                      ? "var(--color-success)"
                      : Number(cb.food_cost_pct) <= 45
                        ? "var(--color-warning)"
                        : "var(--color-danger)";
                  return (
                    <tr key={cb.producto_id} className="align-top transition-colors hover:bg-page">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-heading">{cb.nombre}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span
                            className="inline-flex rounded-[5px] border px-1.5 py-0.5 text-[10.5px] font-semibold"
                            style={badgeStyle(esCupo ? "var(--color-warning)" : "var(--color-primary)")}
                          >
                            {esCupo ? `Cupo (${cb.stock_actual}) + Comp.` : "Kit Virtual BOM"}
                          </span>
                          {cb.ahorro_cliente_usd > 0 && (
                            <span className="text-[11px] text-muted">
                              Ahorro cliente: {fmtUsd(cb.ahorro_cliente_usd)} ({Number(cb.ahorro_cliente_pct).toFixed(0)}%)
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="max-w-[320px] px-3.5 py-3">
                        {cb.tiene_receta ? (
                          <ul className="space-y-0.5 text-[12px] text-body">
                            {cb.componentes.map((cp) => (
                              <li key={cp.id} className="flex items-center justify-between gap-2">
                                <span className="truncate">
                                  <strong className="text-heading">
                                    {Number(cp.cantidad_insumo)}×
                                  </strong>{" "}
                                  {cp.producto_insumo_nombre}
                                </span>
                                <span className="shrink-0 text-[11px] text-muted">
                                  {fmtUsd(cp.costo_linea_usd)} · stk {cp.stock_disponible_sede}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-[12px] italic text-muted">Sin receta configurada</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3 text-right">
                        <div className="font-semibold text-heading">{fmtUsd(cb.precio_usd)}</div>
                        <div className="text-[11px] text-muted">{fmtBs(cb.precio_bs)}</div>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3 text-right">
                        {cb.tiene_receta ? (
                          <>
                            <div className="font-semibold text-heading">{fmtUsd(cb.costo_bom_usd)}</div>
                            <div className="text-[11px] text-muted">{fmtBs(cb.costo_bom_bs)}</div>
                          </>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3 text-right">
                        {cb.tiene_receta ? (
                          <>
                            <div className="font-semibold text-success">
                              {fmtUsd(cb.margen_bruto_usd)} ({Number(cb.margen_bruto_pct).toFixed(1)}%)
                            </div>
                            <div className="text-[11px] font-semibold" style={{ color: fcColor }}>
                              Food Cost: {Number(cb.food_cost_pct).toFixed(1)}%
                            </div>
                          </>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="px-3.5 py-3 text-right">
                        <div
                          className="font-semibold"
                          style={{
                            color: cb.stock_armable <= 0 ? "var(--color-danger)" : "var(--text-heading)",
                          }}
                        >
                          {cb.stock_armable} uds
                        </div>
                        {cb.componente_cuello_botella && (
                          <div
                            title={`Limitado por: ${cb.componente_cuello_botella}`}
                            className="max-w-[150px] truncate text-[10.5px] text-muted"
                          >
                            Límite: {cb.componente_cuello_botella}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {puedeEditar && (
                            <button
                              type="button"
                              onClick={() => abrirEditarReceta(cb)}
                              className="press-tactile rounded-[6px] border border-subtle bg-page px-2.5 py-1 text-[11.5px] font-semibold text-heading hover:border-primary"
                            >
                              Receta BOM
                            </button>
                          )}
                          {cb.tiene_receta && (
                            <button
                              type="button"
                              onClick={() => {
                                setComboVenta(cb);
                                setVentaQty("1");
                                setVentaRef("");
                              }}
                              className="press-tactile rounded-[6px] bg-primary px-2.5 py-1 text-[11.5px] font-semibold text-inverse hover:bg-secondary"
                            >
                              Vender 261
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* MODAL CREAR / EDITAR RECETA BOM */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editCombo ? `Receta BOM — ${editCombo.nombre}` : "Nuevo Combo con Receta BOM"}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={(e) => void handleGuardarCombo(e)} className="space-y-4">
          {!editCombo && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[12px] font-semibold text-heading">
                  Nombre del Combo *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={fNombre}
                  onChange={(e) => setFNombre(e.target.value)}
                  placeholder="Ej. Combo Pareja Estreno"
                  className="h-10 w-full rounded-[8px] border border-subtle bg-surface px-3 text-[13px] text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold text-heading">
                  Descripción
                </label>
                <input
                  type="text"
                  value={fDesc}
                  onChange={(e) => setFDesc(e.target.value)}
                  placeholder="Opcional"
                  className="h-10 w-full rounded-[8px] border border-subtle bg-surface px-3 text-[13px] text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">
                PVP Combo Con IVA (USD) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.10"
                required
                value={fPrecio}
                onChange={(e) => setFPrecio(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-subtle bg-surface px-3 text-right text-[13px] font-semibold tabular-nums text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">
                Modo de Inventario ERP
              </label>
              <select
                value={fModo}
                onChange={(e) => setFModo(e.target.value as ModoComboInventario)}
                className="h-10 w-full rounded-[8px] border border-subtle bg-surface px-3 text-[12.5px] font-medium text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              >
                <option value="kit_virtual">Kit Virtual (solo rebaja componentes)</option>
                <option value="cupo_y_componentes">Cupo + Componentes (promo/coleccionable)</option>
              </select>
            </div>
            {fModo === "cupo_y_componentes" ? (
              <div>
                <label className="mb-1 block text-[12px] font-semibold text-heading">
                  Cupo propio del Combo (uds)
                </label>
                <input
                  type="number"
                  min={0}
                  value={fStockCupo}
                  onChange={(e) => setFStockCupo(e.target.value)}
                  className="h-10 w-full rounded-[8px] border border-subtle bg-surface px-3 text-right text-[13px] tabular-nums text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                />
              </div>
            ) : (
              <div className="flex items-end pb-2 text-[11.5px] text-muted">
                Stock calculado en vivo desde los componentes.
              </div>
            )}
          </div>

          {/* Lista dinámica de componentes unitarios */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[12px] font-semibold text-heading">
                Productos Unitarios de la Receta *
              </label>
              <button
                type="button"
                onClick={agregarComponente}
                className="text-[12px] font-semibold text-primary-ink hover:underline"
              >
                + Agregar componente
              </button>
            </div>
            <div className="space-y-2">
              {fLineas.map((ln, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-[8px] border border-subtle bg-page p-2.5 sm:grid-cols-12"
                >
                  <select
                    value={ln.producto_insumo_id}
                    onChange={(e) =>
                      actualizarLinea(idx, { producto_insumo_id: Number(e.target.value) })
                    }
                    className="h-9 rounded-[6px] border border-subtle bg-surface px-2.5 text-[12.5px] text-heading sm:col-span-6 focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                  >
                    {(resumen?.productos_unitarios ?? []).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nombre} ({u.categoria}) · Costo {fmtUsd(u.costo_erp_usd)} · Stk {u.stock_actual}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.25"
                    min="0.25"
                    required
                    value={ln.cantidad_insumo}
                    onChange={(e) => actualizarLinea(idx, { cantidad_insumo: e.target.value })}
                    className="h-9 rounded-[6px] border border-subtle bg-surface px-2.5 text-right text-[12.5px] font-semibold tabular-nums text-heading sm:col-span-2 focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                    title="Unidades por combo"
                  />
                  <select
                    value={ln.almacen_origen_tipo}
                    onChange={(e) =>
                      actualizarLinea(idx, {
                        almacen_origen_tipo: e.target.value as AlmacenOrigenBOM,
                      })
                    }
                    className="h-9 rounded-[6px] border border-subtle bg-surface px-2 text-[12px] text-heading sm:col-span-3 focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                  >
                    {(Object.keys(ALMACEN_BOM_LABEL) as AlmacenOrigenBOM[]).map((k) => (
                      <option key={k} value={k}>
                        {ALMACEN_BOM_LABEL[k]}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center justify-end sm:col-span-1">
                    <button
                      type="button"
                      disabled={fLineas.length <= 1}
                      onClick={() => eliminarLinea(idx)}
                      className="rounded-[6px] px-2 py-1 text-[12px] font-semibold text-muted hover:text-danger disabled:opacity-30"
                      title="Quitar componente"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Simulador de Costo y Margen en Vivo */}
          <div className="grid grid-cols-2 gap-3 rounded-[10px] border border-subtle bg-page p-3.5 text-[12.5px] tabular-nums sm:grid-cols-4">
            <div>
              <span className="block text-[11px] text-muted">Costo BOM Real</span>
              <strong className="text-[15px] text-heading">
                {fmtUsd(simulacionCosteo.costoBom)}
              </strong>
            </div>
            <div>
              <span className="block text-[11px] text-muted">PVP Sin IVA (16%)</span>
              <strong className="text-[15px] text-heading">
                {fmtUsd(simulacionCosteo.pvpSinIva)}
              </strong>
            </div>
            <div>
              <span className="block text-[11px] text-muted">Margen Bruto</span>
              <strong className="text-[15px] text-success">
                {fmtUsd(simulacionCosteo.margenUsd)} ({simulacionCosteo.margenPct.toFixed(1)}%)
              </strong>
            </div>
            <div>
              <span className="block text-[11px] text-muted">Food Cost / Ahorro</span>
              <strong className="text-[15px] text-primary-ink">
                {simulacionCosteo.foodCostPct.toFixed(1)}%
              </strong>
              <span className="block text-[10.5px] text-muted">
                Ahorro cliente: {simulacionCosteo.ahorroPct.toFixed(0)}%
              </span>
            </div>
          </div>

          <label className="flex items-center gap-2 text-[12.5px] font-medium text-heading">
            <input
              type="checkbox"
              checked={fReplicar}
              onChange={(e) => setFReplicar(e.target.checked)}
              className="h-4 w-4 accent-[var(--color-primary)]"
            />
            Replicar esta receta BOM automáticamente en las 20 sedes del circuito
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="press-tactile h-10 rounded-[8px] border border-subtle bg-surface px-4 text-[13px] font-semibold text-heading"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="press-tactile h-10 rounded-[8px] bg-primary px-5 text-[13px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
            >
              {guardando ? "Guardando…" : "✓ Guardar Receta BOM"}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL VENDER COMBO (SALIDA POS 261 CON EXPLOSIÓN BOM) */}
      <Modal
        open={comboVenta !== null}
        onClose={() => setComboVenta(null)}
        title={comboVenta ? `Venta POS 261 — ${comboVenta.nombre}` : ""}
        maxWidthClass="max-w-lg"
      >
        {comboVenta && (
          <form onSubmit={(e) => void handleVenderPos(e)} className="space-y-4">
            <div className="rounded-[8px] border border-subtle bg-page p-3.5 text-[12.5px]">
              <p className="font-semibold text-heading">
                Al confirmar, el motor ERP (Mov. 261) rebajará automáticamente:
              </p>
              <ul className="mt-2 space-y-1 text-body tabular-nums">
                {comboVenta.modo_combo_inventario === "cupo_y_componentes" && (
                  <li className="font-semibold text-warning">
                    • -{Math.max(1, Number(ventaQty) || 1)}× Cupo propio del Combo ({comboVenta.nombre})
                  </li>
                )}
                {comboVenta.componentes.map((cp) => (
                  <li key={cp.id}>
                    • <strong>-{Math.max(1, Math.round((Number(ventaQty) || 1) * Number(cp.cantidad_insumo)))}×</strong>{" "}
                    {cp.producto_insumo_nombre}{" "}
                    <span className="text-muted">({ALMACEN_BOM_LABEL[cp.almacen_origen_tipo] ?? cp.almacen_origen_tipo})</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[12px] font-semibold text-heading">
                  Cantidad de Combos *
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  required
                  value={ventaQty}
                  onChange={(e) => setVentaQty(e.target.value)}
                  className="h-10 w-full rounded-[8px] border border-subtle bg-surface px-3 text-right text-[13px] font-semibold tabular-nums text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold text-heading">
                  Referencia POS / Factura
                </label>
                <input
                  type="text"
                  value={ventaRef}
                  onChange={(e) => setVentaRef(e.target.value)}
                  placeholder="Ej. POS-CAJA02-0094"
                  className="h-10 w-full rounded-[8px] border border-subtle bg-surface px-3 text-[13px] text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setComboVenta(null)}
                className="press-tactile h-10 rounded-[8px] border border-subtle bg-surface px-4 text-[13px] font-semibold text-heading"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={vendiendo}
                className="press-tactile h-10 rounded-[8px] bg-primary px-5 text-[13px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
              >
                {vendiendo ? "Contabilizando 261…" : "✓ Confirmar Salida POS 261"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

"use client";

import FullCalendar, { type EventClickInfo, type EventInput } from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/react/daygrid";
import interactionPlugin from "@fullcalendar/react/interaction";
import timeGridPlugin from "@fullcalendar/react/timegrid";

import { ROL_LABEL } from "@/lib/format";
import type { Empleado, EstadoTurno, Turno } from "@/types";

interface CalendarioTurnosProps {
  turnos: Turno[];
  empleadoPorId: Map<number, Empleado>;
  salaPorId: Map<number, string>;
  fechaInicial?: string;
  onSelectTurno: (turno: Turno) => void;
}

const COLOR_POR_ESTADO: Record<EstadoTurno, string> = {
  programado: "var(--color-secondary)",
  en_curso: "var(--color-primary)",
  finalizado: "var(--color-success)",
  cancelado: "var(--color-danger)",
};

export function CalendarioTurnos({
  turnos,
  empleadoPorId,
  salaPorId,
  fechaInicial,
  onSelectTurno,
}: CalendarioTurnosProps) {
  const turnoPorId = new Map(turnos.map((t) => [String(t.id), t]));

  const events: EventInput[] = turnos.map((turno) => {
    const emp = empleadoPorId.get(turno.empleado_id);
    const nombre = emp ? emp.nombre : `Empleado #${turno.empleado_id}`;
    const rol = emp ? ROL_LABEL[emp.rol] : "";
    const sala =
      turno.sala_id !== null
        ? (salaPorId.get(turno.sala_id) ?? `Sala #${turno.sala_id}`)
        : turno.area;
    const color = COLOR_POR_ESTADO[turno.estado];

    return {
      id: String(turno.id),
      title: rol ? `${nombre} (${rol}) · ${sala}` : `${nombre} · ${sala}`,
      start: turno.fecha_inicio,
      end: turno.fecha_fin,
      backgroundColor: color,
      borderColor: color,
    };
  });

  function handleEventClick(info: EventClickInfo) {
    const encontrado = turnoPorId.get(info.event.id);
    if (encontrado) onSelectTurno(encontrado);
  }

  return (
    <div className="rounded-md border border-subtle bg-surface p-4">
      <FullCalendar
        key={fechaInicial ?? "default"}
        plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
        initialView="timeGridWeek"
        initialDate={fechaInicial || undefined}
        locale="es"
        firstDay={1}
        allDaySlot={false}
        slotMinTime="06:00:00"
        slotMaxTime="24:00:00"
        height="auto"
        headerToolbar={{
          left: "prev,next today",
          center: "title",
          right: "timeGridWeek,dayGridMonth",
        }}
        events={events}
        eventClick={handleEventClick}
      />
    </div>
  );
}

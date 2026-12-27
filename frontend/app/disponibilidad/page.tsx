"use client";

import Link from "next/link";

import { FormDisponibilidad } from "@/components/FormDisponibilidad";
import { PageHeader } from "@/components/ModuloUI";
import { useAuth } from "@/context/AuthContext";
import { ROLES_GESTIONAR_TURNOS } from "@/lib/format";

export default function DisponibilidadPage() {
  const { hasRole } = useAuth();
  const permitido = hasRole(ROLES_GESTIONAR_TURNOS);

  if (!permitido) {
    return (
      <section className="rounded-md border border-subtle bg-surface p-6">
        <h1 className="text-h2 text-heading">Acceso restringido</h1>
        <p className="mt-2 max-w-prose text-body">
          La consulta de disponibilidad de personal está reservada a roles de Supervisión y Gerencia.
        </p>
        <Link
          href="/turnos"
          className="mt-4 inline-block rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse hover:bg-secondary"
        >
          Volver a turnos
        </Link>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Disponibilidad de personal"
        subtitle="Identifica empleados activos sin turnos solapados en un rango horario para asignar turnos u órdenes de trabajo."
      />

      <FormDisponibilidad />
    </div>
  );
}

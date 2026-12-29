"use client";

import { useEffect } from "react";

export default function ResumenError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Log diagnóstico en consola para trazabilidad sin romper la navegación
    console.error("ResumenError:", error);
  }, [error]);

  return (
    <div className="mx-auto max-w-xl rounded-lg border border-subtle bg-surface p-6">
      <h2 className="text-h2 text-heading">No se pudo renderizar el resumen</h2>
      <p className="mt-2 text-body text-muted">
        Ocurrió un error al procesar los datos del tablero ({error.message || "error inesperado"}).
      </p>
      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => reset()}
          className="h-10 rounded-sm bg-primary px-4 text-control font-semibold text-inverse hover:bg-primary-hover"
        >
          Reintentar carga
        </button>
      </div>
    </div>
  );
}

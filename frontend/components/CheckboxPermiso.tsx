"use client";

interface CheckboxPermisoProps {
  modulo: string;
  accion: string;
  checked: boolean;
  personalizado: boolean;
  disabled?: boolean;
  onChange: (nextChecked: boolean) => void;
}

const ACCION_LABEL: Record<string, string> = {
  ver: "Ver",
  crear: "Crear",
  editar: "Editar",
  eliminar: "Eliminar",
  cambiar_estado: "Cambiar estado",
  cancelar: "Cancelar",
  completar: "Completar",
  generar_preventivas: "Generar preventivas",
  asignar_tecnico: "Asignar técnico",
  ver_disponibilidad: "Ver disponibilidad",
  ingestar: "Ingestar POS",
  admin: "Administrar",
};

export function CheckboxPermiso({
  modulo,
  accion,
  checked,
  personalizado,
  disabled = false,
  onChange,
}: CheckboxPermisoProps) {
  const id = `perm-${modulo}-${accion}`;
  const label = ACCION_LABEL[accion] ?? accion.replaceAll("_", " ");

  return (
    <label
      htmlFor={id}
      className={`flex cursor-pointer items-center justify-between gap-2 rounded-sm border px-3 py-2 text-small ${
        personalizado
          ? "border-warning bg-page"
          : "border-subtle bg-surface"
      } ${disabled ? "cursor-not-allowed opacity-60" : "hover:bg-page"}`}
    >
      <span className="flex items-center gap-2">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="h-4 w-4 accent-[var(--color-primary)]"
        />
        <span className="font-medium text-heading">{label}</span>
      </span>

      <span
        className={`inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[11px] font-semibold ${
          personalizado
            ? "bg-warning text-inverse"
            : "border border-subtle bg-page text-body"
        }`}
      >
        <span aria-hidden="true">{personalizado ? "◆" : "●"}</span>
        {personalizado ? "Personalizado" : "Heredado"}
      </span>
    </label>
  );
}

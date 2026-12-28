"use client";

import { Modal } from "@/components/Modal";

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  impacto?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "primary";
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Diálogo de confirmación reutilizable para acciones destructivas o masivas. */
export function ConfirmModal({
  open,
  title,
  description,
  impacto,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  variant = "danger",
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  return (
    <Modal
      open={open}
      title={title}
      description={description}
      maxWidthClass="max-w-md"
      closeOnBackdrop={false}
      onClose={loading ? () => {} : onCancel}
    >
      <div className="space-y-4">
        {impacto && (
          <div
            role="note"
            className={`rounded-r-sm border-l-4 bg-page px-4 py-3 text-small ${
              variant === "danger"
                ? "border-danger text-danger"
                : "border-warning text-warning"
            }`}
          >
            <span aria-hidden="true" className="mr-1.5 font-semibold">
              ⚠
            </span>
            <span className="text-body">{impacto}</span>
          </div>
        )}

        <div className="flex justify-end gap-3 border-t border-subtle pt-4">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="rounded-sm border border-subtle bg-surface px-4 py-2 text-small font-semibold text-heading transition-colors hover:bg-page disabled:opacity-60"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`rounded-sm px-4 py-2 text-small font-semibold transition-colors disabled:cursor-wait disabled:opacity-60 ${
              variant === "danger"
                ? "bg-danger text-on-danger hover:bg-secondary hover:text-inverse"
                : "bg-primary text-inverse hover:bg-secondary"
            }`}
          >
            {loading ? "Ejecutando…" : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

"use client";

import { useState } from "react";

import { Modal } from "@/components/Modal";

interface ModalResetPasswordProps {
  open: boolean;
  email: string;
  passwordTemporal: string;
  titulo?: string;
  onClose: () => void;
}

export function ModalResetPassword({
  open,
  email,
  passwordTemporal,
  titulo = "Contraseña temporal generada",
  onClose,
}: ModalResetPasswordProps) {
  const [copiada, setCopiada] = useState(false);

  async function handleCopiar() {
    try {
      await navigator.clipboard.writeText(passwordTemporal);
      setCopiada(true);
      setTimeout(() => setCopiada(false), 2500);
    } catch {
      setCopiada(false);
    }
  }

  return (
    <Modal
      open={open}
      title={titulo}
      description={`Entregue esta contraseña temporal a ${email}. Deberá cambiarla en su próximo inicio de sesión.`}
      closeOnBackdrop={false}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="rounded-sm border border-subtle bg-page p-4">
          <p className="text-small font-semibold text-body">Contraseña temporal</p>
          <div className="mt-2 flex items-center justify-between gap-3">
            <code
              data-testid="password-temporal-value"
              className="select-all font-mono text-h2 font-semibold text-heading"
            >
              {passwordTemporal}
            </code>
            <button
              type="button"
              onClick={() => void handleCopiar()}
              className="rounded-sm border border-subtle bg-surface px-3 py-1.5 text-small font-semibold text-heading transition-colors hover:bg-page"
            >
              {copiada ? "✓ Copiada" : "Copiar"}
            </button>
          </div>
        </div>

        <div
          role="note"
          className="rounded-r-sm border-l-4 border-warning bg-page px-4 py-3 text-small text-body"
        >
          <span aria-hidden="true" className="mr-1.5 font-semibold text-warning">
            ⚠
          </span>
          Por seguridad, esta clave solo se muestra una vez. Si la pierde, ejecute nuevamente
          el reseteo de contraseña.
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse transition-colors hover:bg-secondary"
          >
            Entendido
          </button>
        </div>
      </div>
    </Modal>
  );
}

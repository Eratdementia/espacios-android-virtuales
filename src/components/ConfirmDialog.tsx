import { useEffect, useRef, useState } from "react";

/** Confirmación de borrado. Solo llama a onConfirm una vez. */
export function ConfirmDialog({
  spaceName,
  onConfirm,
  onCancel,
}: {
  spaceName: string;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);
  const sent = useRef(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelRef.current?.focus(), []);

  const confirm = async () => {
    if (sent.current) return;
    sent.current = true;
    setBusy(true);
    try {
      await onConfirm();
    } catch (e) {
      setError((e as Error).message);
      sent.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="confirm-title" className="w-full max-w-md rounded-xl bg-white p-5 text-slate-900 shadow-xl dark:bg-slate-800 dark:text-slate-100">
        <h2 id="confirm-title" className="text-lg font-semibold">¿Eliminar «{spaceName}»?</h2>
        <p className="mt-2 text-sm">
          Se borrarán para siempre las cuentas, apps y datos de este espacio. No se puede deshacer.
          Los demás espacios no cambian.
        </p>
        {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button ref={cancelRef} type="button" disabled={busy} onClick={onCancel} className="rounded-lg px-4 py-2 text-sm hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-700">
            Cancelar
          </button>
          <button type="button" disabled={busy} onClick={confirm} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60">
            {busy ? "Eliminando…" : "Eliminar para siempre"}
          </button>
        </div>
      </div>
    </div>
  );
}

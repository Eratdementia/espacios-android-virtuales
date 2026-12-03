import { useEffect, useState } from "react";
import type { DeviceType } from "../../shared/types.ts";

export function AddSpaceDialog({
  defaultName,
  onCreate,
  onCancel,
}: {
  defaultName: string;
  onCreate: (name: string, t: DeviceType) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(defaultName);
  const [type, setType] = useState<DeviceType>("celular");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) return setError("Escribe un nombre para el espacio.");
    setBusy(true);
    setError(undefined);
    try {
      await onCreate(name.trim(), type);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const option = (value: DeviceType, label: string, hint: string) => (
    <div className={`flex flex-1 flex-col rounded-lg border p-3 text-sm ${type === value ? "border-sky-500 bg-sky-50 dark:bg-sky-950" : "border-slate-300 dark:border-slate-600"}`}>
      <label className="flex cursor-pointer items-center gap-2 font-medium">
        <input type="radio" name="tipo" value={value} checked={type === value} onChange={() => setType(value)} aria-describedby={`hint-${value}`} />
        {label}
      </label>
      <span id={`hint-${value}`} className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</span>
    </div>
  );

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/50 p-4">
      <form role="dialog" aria-modal="true" aria-labelledby="add-title" onSubmit={submit} className="w-full max-w-md rounded-xl bg-white p-5 text-slate-900 shadow-xl dark:bg-slate-800 dark:text-slate-100">
        <h2 id="add-title" className="text-lg font-semibold">Nuevo espacio</h2>
        <label htmlFor="space-name" className="mt-4 block text-sm font-medium">Nombre</label>
        <input
          id="space-name"
          autoFocus
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900"
        />
        <fieldset className="mt-4">
          <legend className="text-sm font-medium">Tipo</legend>
          <div className="mt-1 flex gap-2">
            {option("celular", "Celular", "Pantalla vertical")}
            {option("tablet", "Tablet", "Pantalla horizontal, más grande")}
          </div>
        </fieldset>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Cada espacio ocupa entre 4 y 8 GB de disco y tiene sus propias cuentas y datos.</p>
        {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onCancel} className="rounded-lg px-4 py-2 text-sm hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-700">
            Cancelar
          </button>
          <button type="submit" disabled={busy} className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-60">
            {busy ? "Creando…" : "Crear"}
          </button>
        </div>
      </form>
    </div>
  );
}

import { useEffect, useState } from "react";
import { SPACE_COLORS, type Space, type SpaceColor } from "../../shared/types.ts";
import { COLOR_STYLES } from "../colors.ts";

export function EditSpaceDialog({
  space,
  onSave,
  onCancel,
}: {
  space: Space;
  onSave: (patch: { name: string; color: SpaceColor }) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(space.name);
  const [color, setColor] = useState<SpaceColor>(space.color ?? "gris");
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
      await onSave({ name: name.trim(), color });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/50 p-4">
      <form role="dialog" aria-modal="true" aria-labelledby="edit-title" onSubmit={submit} className="w-full max-w-md rounded-xl bg-white p-5 text-slate-900 shadow-xl dark:bg-slate-800 dark:text-slate-100">
        <h2 id="edit-title" className="text-lg font-semibold">Editar espacio</h2>
        <label htmlFor="edit-name" className="mt-4 block text-sm font-medium">Nombre</label>
        <input
          id="edit-name"
          autoFocus
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900"
        />
        <fieldset className="mt-4">
          <legend className="text-sm font-medium">Color</legend>
          <div className="mt-1 grid grid-cols-4 gap-2">
            {SPACE_COLORS.map((c) => (
              <label
                key={c}
                className={`flex cursor-pointer items-center gap-2 rounded-lg border p-2 text-sm ${color === c ? "border-sky-500 bg-sky-50 dark:bg-sky-950" : "border-slate-300 dark:border-slate-600"}`}
              >
                <input type="radio" name="color" value={c} checked={color === c} onChange={() => setColor(c)} className="sr-only" />
                <span aria-hidden="true" className={`h-4 w-4 shrink-0 rounded-full ${COLOR_STYLES[c].band}`} />
                {COLOR_STYLES[c].label}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Cambiar el nombre no toca las apps, cuentas ni datos del espacio.</p>
        {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onCancel} className="rounded-lg px-4 py-2 text-sm hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-700">
            Cancelar
          </button>
          <button type="submit" disabled={busy} className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-60">
            {busy ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </form>
    </div>
  );
}

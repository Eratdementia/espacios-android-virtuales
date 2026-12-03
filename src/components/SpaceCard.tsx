import type { Action, Mode, Space } from "../../shared/types.ts";
import { Screen } from "./Screen.tsx";

const STATUS: Record<Space["status"], { label: string; cls: string }> = {
  apagado: { label: "Apagado", cls: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200" },
  encendiendo: { label: "Encendiendo…", cls: "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200" },
  encendido: { label: "Encendido", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200" },
  error: { label: "Error", cls: "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200" },
};

export function SpaceCard({
  space,
  mode,
  selected,
  busy,
  message,
  onSelect,
  onStart,
  onStop,
  onDelete,
  onAction,
}: {
  space: Space;
  mode: Mode;
  selected: boolean;
  busy: boolean;
  message?: { kind: "error" | "aviso"; text: string };
  onSelect: () => void;
  onStart: () => void;
  onStop: () => void;
  onDelete: () => void;
  onAction: (a: Action) => void;
}) {
  const st = STATUS[space.status];
  const on = space.status === "encendido";
  const active = mode === "todos" ? on : selected && on;
  const btn = "rounded-md border border-slate-300 px-2.5 py-1 text-sm hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-700";
  const error = message?.kind === "error" ? message.text : space.status === "error" ? space.error : undefined;

  return (
    <article
      aria-label={space.name}
      className={`flex flex-col rounded-xl border bg-white p-3 shadow-sm dark:bg-slate-800 ${active ? "border-sky-500 ring-2 ring-sky-500/40" : "border-slate-200 dark:border-slate-700"} ${space.deviceType === "tablet" ? "w-[30rem]" : "w-72"} max-w-full`}
    >
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate font-medium" title={space.name}>{space.name}</h2>
        <span className="text-xs text-slate-500 dark:text-slate-400">{space.deviceType === "tablet" ? "Tablet" : "Celular"}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs ${st.cls}`}>{st.label}</span>
      </div>

      <div className="mt-2">
        {on ? (
          <Screen spaceId={space.id} onAction={(a) => { if (mode === "solo-uno" && !selected) onSelect(); onAction(a); }} />
        ) : (
          <div className={`flex items-center justify-center rounded-lg bg-slate-100 text-sm text-slate-500 dark:bg-slate-900 dark:text-slate-400 ${space.deviceType === "tablet" ? "aspect-[16/10]" : "aspect-[9/20]"}`}>
            {space.status === "encendiendo" ? "Arrancando Android (unos 30 s)…" : "Pantalla apagada"}
          </div>
        )}
      </div>

      {error && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {(message?.kind === "aviso" || space.warning) && (
        <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">{message?.kind === "aviso" ? message.text : space.warning}</p>
      )}

      <div className="mt-2 flex flex-wrap gap-1.5">
        <button className={btn} disabled={!on} onClick={() => onAction({ kind: "key", key: "back" })} aria-label="Atrás">◁ Atrás</button>
        <button className={btn} disabled={!on} onClick={() => onAction({ kind: "key", key: "home" })} aria-label="Inicio">○ Inicio</button>
        <button className={btn} disabled={!on} onClick={() => onAction({ kind: "key", key: "recents" })} aria-label="Recientes">□ Recientes</button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {on || space.status === "encendiendo" ? (
          <button className={btn} disabled={busy || space.status === "encendiendo"} onClick={onStop}>Apagar</button>
        ) : (
          <button className={btn} disabled={busy} onClick={onStart}>Encender</button>
        )}
        {mode === "solo-uno" && (
          <button className={btn} disabled={selected} aria-pressed={selected} onClick={onSelect}>{selected ? "Seleccionado" : "Seleccionar"}</button>
        )}
        <button className={`${btn} ml-auto text-red-600 dark:text-red-400`} disabled={busy} onClick={onDelete}>Eliminar</button>
      </div>
    </article>
  );
}

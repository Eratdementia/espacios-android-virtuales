import { useRef, useState } from "react";
import { WIDTH_MAX, WIDTH_MIN, type Action, type Mode, type Space } from "../../shared/types.ts";
import { COLOR_STYLES, DEFAULT_WIDTH } from "../colors.ts";
import type { AudioState } from "../audio.ts";
import { AudioButton } from "./AudioButton.tsx";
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
  onEdit,
  onResize,
  onAction,
  audioSupported,
  onListen,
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
  onEdit: () => void;
  onResize: (width: number) => void;
  audioSupported: boolean;
  onListen: (onState: (s: AudioState) => void) => { stop(): void };
  onAction: (a: Action) => void;
}) {
  const st = STATUS[space.status];
  const on = space.status === "encendido";
  const active = mode === "todos" ? on : selected && on;
  const btn = "rounded-md border border-slate-300 px-2.5 py-1 text-sm hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-700";
  const colors = COLOR_STYLES[space.color ?? "gris"];
  const [dragWidth, setDragWidth] = useState<number>();
  const drag = useRef<{ x: number; w: number; pointer: number }>(undefined);
  const width = dragWidth ?? space.width ?? DEFAULT_WIDTH[space.deviceType];
  const clamp = (w: number) => Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, Math.round(w)));

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    // Parte del ancho que se ve (max-w-full puede achicar la tarjeta), no del guardado.
    const seen = e.currentTarget.parentElement?.getBoundingClientRect().width;
    const w = clamp(seen && seen > 0 ? seen : width);
    drag.current = { x: e.clientX, w, pointer: e.pointerId };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragWidth(w);
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d && d.pointer === e.pointerId) setDragWidth(clamp(d.w + e.clientX - d.x));
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = undefined;
    const w = clamp(d.w + e.clientX - d.x);
    setDragWidth(undefined);
    if (w !== (space.width ?? DEFAULT_WIDTH[space.deviceType])) onResize(w);
  };

  const error = message?.kind === "error" ? message.text : space.status === "error" ? space.error : undefined;

  return (
    <article
      aria-label={space.name}
      style={{ width }}
      className={`relative flex max-w-full flex-col overflow-hidden rounded-xl border-2 bg-white p-3 pt-0 shadow-sm dark:bg-slate-800 ${colors.border} ${active ? "ring-2 ring-sky-500/60 ring-offset-2 ring-offset-slate-50 dark:ring-offset-slate-950" : ""}`}
    >
      <div aria-hidden="true" className={`-mx-3 mb-2 h-1.5 ${colors.band}`} />
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate font-medium" title={space.name}>{space.name}</h2>
        <button
          type="button"
          onClick={onEdit}
          aria-label={`Editar «${space.name}»`}
          title="Editar nombre y color"
          className="rounded-md px-1.5 py-0.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-700"
        >
          ✏️
        </button>
        {on && <AudioButton name={space.name} supported={audioSupported} listen={onListen} />}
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
        <button className={btn} disabled={!on} onClick={() => onAction({ kind: "key", key: "volume_down" })} aria-label={`Bajar volumen de «${space.name}»`} title="Bajar volumen">Vol −</button>
        <button className={btn} disabled={!on} onClick={() => onAction({ kind: "key", key: "volume_up" })} aria-label={`Subir volumen de «${space.name}»`} title="Subir volumen">Vol +</button>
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
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Cambiar tamaño"
        aria-valuemin={WIDTH_MIN}
        aria-valuemax={WIDTH_MAX}
        aria-valuenow={width}
        title="Arrastra para cambiar el tamaño"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => { drag.current = undefined; setDragWidth(undefined); }}
        className="absolute bottom-0 right-0 h-5 w-5 cursor-nwse-resize touch-none select-none text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
      >
        <svg viewBox="0 0 20 20" className="h-full w-full" aria-hidden="true">
          <path d="M18 8 8 18M18 13l-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </div>
    </article>
  );
}

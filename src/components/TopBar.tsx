import { useState } from "react";
import type { Mode } from "../../shared/types.ts";

export function TopBar({
  mode,
  onMode,
  onAdd,
  onSendText,
  onKey,
  targetsLabel,
  connected,
}: {
  mode: Mode;
  onMode: (m: Mode) => void;
  onAdd: () => void;
  onSendText: (t: string) => void;
  onKey: (k: "enter" | "delete") => void;
  targetsLabel: string;
  connected: boolean;
}) {
  const [text, setText] = useState("");
  const send = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text) return;
    onSendText(text);
    setText("");
  };

  const modeBtn = (m: Mode, label: string) => (
    <label className={`cursor-pointer rounded-md px-3 py-1.5 text-sm ${mode === m ? "bg-white font-medium shadow dark:bg-slate-600" : "text-slate-600 dark:text-slate-300"}`}>
      <input type="radio" name="modo" className="sr-only" checked={mode === m} onChange={() => onMode(m)} />
      {label}
    </label>
  );

  return (
    <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-700 dark:bg-slate-900/90">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <h1 className="mr-2 text-lg font-semibold">Espacios Android</h1>
        <fieldset className="flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800" aria-label="Modo de control">
          {modeBtn("solo-uno", "Solo uno")}
          {modeBtn("todos", "Todos")}
        </fieldset>
        <form onSubmit={send} className="flex min-w-0 flex-1 items-center gap-2">
          <input
            aria-label="Texto para enviar"
            placeholder={`Escribir en ${targetsLabel}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-800"
          />
          <button type="submit" className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800">Enviar texto</button>
          <button type="button" onClick={() => onKey("enter")} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800">Intro</button>
          <button type="button" onClick={() => onKey("delete")} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800">Borrar</button>
        </form>
        <button type="button" onClick={onAdd} className="rounded-lg bg-sky-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-sky-700">
          + Añadir espacio
        </button>
      </div>
      {mode === "todos" && (
        <p className="bg-amber-100 px-4 py-1.5 text-sm text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
          Modo Todos: cada toque, texto y tecla se repite en todos los espacios encendidos. Cuidado con «Enviar» en el correo.
        </p>
      )}
      {!connected && (
        <p className="bg-red-100 px-4 py-1.5 text-sm text-red-900 dark:bg-red-900/40 dark:text-red-200">Sin conexión con el servidor. Reintentando…</p>
      )}
    </header>
  );
}

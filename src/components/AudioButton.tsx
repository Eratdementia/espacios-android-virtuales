import { useEffect, useRef, useState } from "react";
import type { AudioState } from "../audio.ts";

const HINT: Record<AudioState, string> = {
  conectando: "Conectando el sonido…",
  sonando: "Sonando",
  "no-disponible": "Este espacio no entrega audio",
  error: "No se pudo reproducir el audio",
};

export function AudioButton({
  name,
  supported,
  listen,
}: {
  name: string;
  supported: boolean;
  listen: (onState: (s: AudioState) => void) => { stop(): void };
}) {
  const [on, setOn] = useState(false);
  const [state, setState] = useState<AudioState>();
  const handle = useRef<{ stop(): void }>(undefined);

  // Al quitar la tarjeta (o al apagarse el espacio) se corta el sonido.
  useEffect(() => () => handle.current?.stop(), []);

  const toggle = () => {
    if (on) {
      handle.current?.stop();
      handle.current = undefined;
      setOn(false);
      setState(undefined);
    } else {
      setOn(true);
      setState("conectando");
      handle.current = listen(setState);
    }
  };

  const bad = state === "no-disponible" || state === "error";
  const title = !supported ? "Este navegador no puede reproducir el audio" : on && state ? HINT[state] : "Activar sonido";
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={!supported}
      aria-pressed={on}
      aria-label={on ? `Silenciar «${name}»` : `Activar sonido de «${name}»`}
      title={title}
      className={`rounded-md px-1.5 py-0.5 text-sm hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-700 ${on && state === "conectando" ? "animate-pulse" : ""} ${bad ? "text-red-600" : ""}`}
    >
      {on ? (bad ? "🔊⚠️" : "🔊") : "🔇"}
    </button>
  );
}

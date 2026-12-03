import { useEffect, useRef, useState } from "react";
import type { Action } from "../../shared/types.ts";
import { videoUrl } from "../api.ts";

/** Código "avc1.PPCCLL" a partir del SPS (NAL tipo 7) en formato Annex B. */
function avcCodec(config: Uint8Array): string | undefined {
  for (let i = 0; i + 4 < config.length; i++) {
    const start3 = config[i] === 0 && config[i + 1] === 0 && config[i + 2] === 1;
    if (start3 && (config[i + 3] & 0x1f) === 7) {
      const hex = (n: number) => n.toString(16).padStart(2, "0");
      return `avc1.${hex(config[i + 4])}${hex(config[i + 5])}${hex(config[i + 6])}`;
    }
  }
  return undefined;
}

const KEYMAP: Record<string, Action> = {
  Enter: { kind: "key", key: "enter" },
  Backspace: { kind: "key", key: "delete" },
};

/** Pantalla en vivo: decodifica H.264 con WebCodecs y convierte ratón/teclado en acciones. */
export function Screen({ spaceId, onAction }: { spaceId: string; onAction: (a: Action) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"conectando" | "ok" | "sin-soporte" | "error">(() =>
    typeof VideoDecoder === "undefined" ? "sin-soporte" : "conectando",
  );
  const dragging = useRef(false);
  const lastMove = useRef(0);

  useEffect(() => {
    if (typeof VideoDecoder === "undefined") return;
    let ws: WebSocket | undefined;
    let decoder: VideoDecoder | undefined;
    let config: Uint8Array | undefined;
    let needKey = true;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const draw = (frame: VideoFrame) => {
      const c = canvas.current;
      if (c) {
        if (c.width !== frame.displayWidth || c.height !== frame.displayHeight) {
          c.width = frame.displayWidth;
          c.height = frame.displayHeight;
        }
        c.getContext("2d")?.drawImage(frame, 0, 0);
      }
      frame.close();
    };

    const configure = (cfg: Uint8Array) => {
      const codec = avcCodec(cfg);
      if (!codec) return;
      decoder?.close();
      decoder = new VideoDecoder({ output: draw, error: () => { needKey = true; } });
      decoder.configure({ codec, optimizeForLatency: true });
      needKey = true;
    };

    const connect = () => {
      ws = new WebSocket(videoUrl(spaceId));
      ws.binaryType = "arraybuffer";
      ws.onmessage = (e) => {
        if (typeof e.data === "string") {
          const m = JSON.parse(e.data);
          if (m.type === "error") setState("error");
          return;
        }
        const buf = new Uint8Array(e.data);
        const type = buf[0];
        const key = buf[1] === 1;
        const pts = Number(new DataView(buf.buffer).getBigUint64(2));
        const data = buf.subarray(10);
        if (type === 0) {
          config = data.slice();
          configure(config);
          return;
        }
        if (!decoder || decoder.state !== "configured") return;
        if (needKey && !key) return;
        let chunk = data;
        if (needKey && config) {
          // Annex B sin "description": el SPS/PPS va delante del primer fotograma completo.
          chunk = new Uint8Array(config.length + data.length);
          chunk.set(config, 0);
          chunk.set(data, config.length);
        }
        needKey = false;
        try {
          decoder.decode(new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp: pts, data: chunk }));
          setState("ok");
        } catch {
          needKey = true;
        }
      };
      ws.onclose = () => {
        if (!stopped) retry = setTimeout(connect, 1500);
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      ws?.close();
      if (decoder && decoder.state !== "closed") decoder.close();
    };
  }, [spaceId]);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  };

  return (
    <div className="relative">
      <canvas
        ref={canvas}
        tabIndex={0}
        aria-label="Pantalla del espacio"
        className="block w-full touch-none rounded-lg bg-black outline-none focus:ring-2 focus:ring-sky-500"
        onPointerDown={(e) => {
          e.currentTarget.focus();
          e.currentTarget.setPointerCapture(e.pointerId);
          dragging.current = true;
          onAction({ kind: "touch", phase: "down", ...pos(e) });
        }}
        onPointerMove={(e) => {
          if (!dragging.current) return;
          const now = performance.now();
          if (now - lastMove.current < 16) return; // ~60 por segundo como máximo
          lastMove.current = now;
          onAction({ kind: "touch", phase: "move", ...pos(e) });
        }}
        onPointerUp={(e) => {
          if (!dragging.current) return;
          dragging.current = false;
          onAction({ kind: "touch", phase: "up", ...pos(e) });
        }}
        onPointerCancel={(e) => {
          if (!dragging.current) return;
          dragging.current = false;
          onAction({ kind: "touch", phase: "up", ...pos(e) });
        }}
        onKeyDown={(e) => {
          if (e.metaKey || e.ctrlKey) return;
          const k = KEYMAP[e.key];
          if (k) onAction(k);
          else if (e.key.length === 1 || /^\p{L}$/u.test(e.key)) onAction({ kind: "text", text: e.key });
          else return;
          e.preventDefault();
        }}
        onPaste={(e) => {
          const t = e.clipboardData.getData("text");
          if (t) onAction({ kind: "text", text: t });
        }}
      />
      {state !== "ok" && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg text-sm text-white/80">
          {state === "conectando" && "Conectando pantalla…"}
          {state === "sin-soporte" && "Este navegador no puede mostrar el video. Usa Chrome, Edge o Safari reciente."}
          {state === "error" && "La pantalla no está disponible."}
        </div>
      )}
    </div>
  );
}

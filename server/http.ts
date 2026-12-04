import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import type { Mode, Space, SpaceColor } from "../shared/types.ts";
import { dispatch, targets, validateAction, type Controller } from "./dispatch.ts";
import type { AudioPacket, VideoPacket } from "./scrcpy.ts";
import type { AudioEvent, VideoInfo } from "./stream.ts";

export interface Manager {
  listSpaces(): Space[];
  refresh(): Promise<void>;
  createSpace(name: string, deviceType: Space["deviceType"]): Promise<Space>;
  startSpace(id: string): Promise<{ warning?: string }>;
  stopSpace(id: string): Promise<void>;
  deleteSpace(id: string): Promise<void>;
  updateSpace(id: string, patch: { name?: string; color?: SpaceColor; width?: number }): Promise<Space>;
}

export interface VideoSource extends Controller {
  subscribe(l: (p: VideoPacket | { type: "info"; info: VideoInfo } | { type: "end" }) => void): () => void;
  /** Opcional: una fuente sin audio se anuncia como no disponible. */
  subscribeAudio?(l: (e: AudioEvent) => void): () => void;
}

export interface AppDeps {
  manager: Manager;
  sessionFor(spaceId: string): VideoSource | undefined | Promise<VideoSource | undefined>;
  staticDir: string | undefined;
  allowedPorts(): number[];
}

const LOCAL_HOSTS = ["127.0.0.1", "localhost"];

/** Puertos de confianza: el propio y, solo en desarrollo, el de Vite. */
export function allowedPortsFor(port: number, dev: boolean): number[] {
  return dev ? [port, 5173] : [port];
}

export function isAllowedOrigin(origin: string, ports: number[]): boolean {
  return LOCAL_HOSTS.some((h) => ports.some((p) => origin === `http://${h}:${p}`));
}

function isAllowedHost(host: string | undefined, ports: number[]): boolean {
  return !!host && LOCAL_HOSTS.some((h) => ports.some((p) => host === `${h}:${p}`));
}

/** Host siempre propio; Origin, si viene, también. */
function allowed(req: IncomingMessage, ports: number[]): boolean {
  if (!isAllowedHost(req.headers.host, ports)) return false;
  const origin = req.headers.origin;
  return origin === undefined || isAllowedOrigin(origin, ports);
}

function json(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 64 * 1024) throw new Error("Petición demasiado grande.");
    chunks.push(c as Buffer);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json",
};

async function serveStatic(dir: string, urlPath: string, res: ServerResponse) {
  const root = resolve(dir);
  let file = normalize(join(root, decodeURIComponent(urlPath)));
  if (file !== root && !file.startsWith(root + sep)) return json(res, 404, { error: "No encontrado" });
  try {
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
  } catch {
    file = join(root, "index.html");
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    json(res, 404, { error: "No encontrado" });
  }
}

/** Paquete de video para el navegador: [tipo, clave, pts(8)] + datos. */
function packVideo(p: VideoPacket): Buffer {
  const head = Buffer.alloc(10);
  head.writeUInt8(p.type === "config" ? 0 : 1, 0);
  head.writeUInt8(p.type === "data" && p.keyframe ? 1 : 0, 1);
  head.writeBigUInt64BE(p.type === "data" ? p.pts : 0n, 2);
  return Buffer.concat([head, p.data]);
}

function packAudio(p: AudioPacket): Buffer {
  const head = Buffer.alloc(9);
  head.writeUInt8(p.type === "config" ? 0 : 1, 0);
  head.writeBigUInt64BE(p.type === "data" ? p.pts : 0n, 1);
  return Buffer.concat([head, p.data]);
}

export type App = Server & { broadcast(msg: unknown): void };

export function createApp(deps: AppDeps): App {
  const { manager } = deps;

  const server = createServer(async (req, res) => {
    if (!allowed(req, deps.allowedPorts())) return json(res, 403, { error: "Prohibido" });
    const url = new URL(req.url ?? "/", "http://x");
    const path = url.pathname;
    try {
      if (path === "/api/spaces" && req.method === "GET") {
        await manager.refresh().catch(() => {});
        return json(res, 200, manager.listSpaces());
      }
      if (path === "/api/spaces" && req.method === "POST") {
        const b = await readJson(req);
        const s = await manager.createSpace(String(b.name ?? ""), b.deviceType as Space["deviceType"]);
        return json(res, 201, s);
      }
      const m = path.match(/^\/api\/spaces\/([\w-]+)(?:\/(start|stop))?$/);
      if (m && req.method === "POST" && m[2] === "start") return json(res, 200, await manager.startSpace(m[1]));
      if (m && req.method === "POST" && m[2] === "stop") { await manager.stopSpace(m[1]); return json(res, 200, {}); }
      if (m && req.method === "DELETE" && !m[2]) { await manager.deleteSpace(m[1]); return json(res, 200, {}); }
      if (m && req.method === "PATCH" && !m[2]) {
        const b = await readJson(req);
        const patch: { name?: string; color?: SpaceColor; width?: number } = {};
        if (b.name !== undefined) patch.name = b.name as string;
        if (b.color !== undefined) patch.color = b.color as SpaceColor;
        if (b.width !== undefined) patch.width = b.width as number;
        return json(res, 200, await manager.updateSpace(m[1], patch));
      }
      if (path.startsWith("/api/")) return json(res, 404, { error: "No encontrado" });
      if (deps.staticDir && req.method === "GET") return serveStatic(deps.staticDir, path, res);
      return json(res, 404, { error: "No encontrado" });
    } catch (e) {
      return json(res, 400, { error: (e as Error).message });
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const controlClients = new Set<WebSocket>();

  server.on("upgrade", (req, socket, head) => {
    const ports = deps.allowedPorts();
    // El navegador siempre manda Origin en WebSocket: se exige.
    if (!isAllowedHost(req.headers.host, ports) || !req.headers.origin || !isAllowedOrigin(req.headers.origin, ports)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      return socket.destroy();
    }
    const path = new URL(req.url ?? "/", "http://x").pathname;
    const video = path.match(/^\/ws\/video\/([\w-]+)$/);
    const audio = path.match(/^\/ws\/audio\/([\w-]+)$/);
    if (path !== "/ws" && !video && !audio) {
      socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) =>
      video ? onVideo(ws, video[1]) : audio ? onAudio(ws, audio[1]) : onControl(ws),
    );
  });

  function onControl(ws: WebSocket) {
    controlClients.add(ws);
    ws.on("close", () => controlClients.delete(ws));
    ws.send(JSON.stringify({ type: "spaces", spaces: manager.listSpaces() }));
    ws.on("message", async (raw) => {
      let msg: { type?: string; action?: unknown; mode?: Mode; selectedId?: string; seq?: number };
      try { msg = JSON.parse(String(raw)); } catch { return; }
      if (msg.type !== "action") return;
      const mode: Mode = msg.mode === "todos" ? "todos" : "solo-uno";
      try {
        // Solo se espera la conexión de los destinos: otro espacio que esté reconectando no retrasa los toques.
        validateAction(msg.action);
        const sessions = new Map<string, VideoSource | undefined>();
        await Promise.all(
          targets(manager.listSpaces(), mode, msg.selectedId).map(async (s) => sessions.set(s.id, await deps.sessionFor(s.id))),
        );
        const results = await dispatch(msg.action as never, mode, msg.selectedId, {
          spaces: () => manager.listSpaces(),
          controllerFor: (s) => sessions.get(s.id),
        });
        const failed = results.filter((r) => !r.ok);
        if (failed.length || results.length === 0) ws.send(JSON.stringify({ type: "result", seq: msg.seq, results }));
      } catch (e) {
        ws.send(JSON.stringify({ type: "result", seq: msg.seq, error: (e as Error).message, results: [] }));
      }
    });
  }

  async function onVideo(ws: WebSocket, spaceId: string) {
    const src = await deps.sessionFor(spaceId);
    if (!src) {
      ws.send(JSON.stringify({ type: "error", error: "La pantalla de este espacio no está disponible." }));
      return ws.close();
    }
    let waitingKey = false;
    const unsubscribe = src.subscribe((p) => {
      if (ws.readyState !== ws.OPEN) return;
      // La sesión terminó (por ejemplo, se reinició scrcpy): el navegador se reconectará a la nueva.
      if (p.type === "end") return ws.close(1012, "reinicio");
      if (p.type === "info") return ws.send(JSON.stringify({ type: "info", ...p.info }));
      // Si el navegador va atrasado, se descartan fotogramas hasta el siguiente completo.
      if (p.type === "data") {
        if (ws.bufferedAmount > 2_000_000) waitingKey = true;
        if (waitingKey && !p.keyframe) return;
        waitingKey = false;
      }
      ws.send(packVideo(p));
    });
    ws.on("close", unsubscribe);
  }

  async function onAudio(ws: WebSocket, spaceId: string) {
    let closed = false;
    ws.on("close", () => { closed = true; });
    const src = await deps.sessionFor(spaceId);
    if (closed) return; // el navegador se fue mientras se esperaba la sesión: no suscribir
    // Sin sesión ahora (p. ej. reabriéndose): 1012 para que el navegador reintente.
    if (!src) return ws.close(1012, "sin sesión");
    if (!src.subscribeAudio) {
      ws.send(JSON.stringify({ type: "unavailable" }));
      return ws.close();
    }
    const unsubscribe = src.subscribeAudio((e) => {
      if (ws.readyState !== ws.OPEN) return;
      if (e.type === "end") return ws.close(1012, "reinicio");
      if (e.type === "info") return ws.send(JSON.stringify({ type: "info", codec: e.codec, format: "s16le", sampleRate: 48000, channels: 2 }));
      if (e.type === "unavailable") return ws.send(JSON.stringify({ type: "unavailable" }));
      if (ws.bufferedAmount > 400_000) return; // ~2 s de PCM atrasado: se descarta audio
      ws.send(packAudio(e));
    });
    ws.on("close", unsubscribe);
  }

  return Object.assign(server, {
    broadcast(msg: unknown) {
      const s = JSON.stringify(msg);
      for (const c of controlClients) if (c.readyState === c.OPEN) c.send(s);
    },
  });
}

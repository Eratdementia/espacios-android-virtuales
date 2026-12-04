import type { Action, DeviceType, Mode, Space, SpaceColor } from "../shared/types.ts";

import { audioSupported, startAudio, type AudioState } from "./audio.ts";

export type SpacePatch = { name?: string; color?: SpaceColor; width?: number };

export interface ActionResult { id: string; ok: boolean; error?: string }

export interface Connection {
  sendAction(action: Action, mode: Mode, selectedId: string | undefined): void;
  close(): void;
}

export interface Api {
  listSpaces(): Promise<Space[]>;
  createSpace(name: string, deviceType: DeviceType): Promise<Space>;
  startSpace(id: string): Promise<{ warning?: string }>;
  stopSpace(id: string): Promise<void>;
  deleteSpace(id: string): Promise<void>;
  updateSpace(id: string, patch: SpacePatch): Promise<Space>;
  listenAudio(id: string, onState: (s: AudioState) => void): { stop(): void };
  audioSupported(): boolean;
  connect(h: {
    onSpaces(s: Space[]): void;
    onResult?(r: { results: ActionResult[]; error?: string }): void;
    onStatus?(connected: boolean): void;
  }): Connection;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  return data as T;
}

const wsUrl = (path: string) => `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${path}`;

export const httpApi: Api = {
  listSpaces: () => call("GET", "/api/spaces"),
  createSpace: (name, deviceType) => call("POST", "/api/spaces", { name, deviceType }),
  startSpace: (id) => call("POST", `/api/spaces/${encodeURIComponent(id)}/start`),
  stopSpace: (id) => call("POST", `/api/spaces/${encodeURIComponent(id)}/stop`),
  deleteSpace: (id) => call("DELETE", `/api/spaces/${encodeURIComponent(id)}`),
  listenAudio: startAudio,
  audioSupported,
  updateSpace: (id, patch) => call("PATCH", `/api/spaces/${encodeURIComponent(id)}`, patch),
  connect(h) {
    let ws: WebSocket | undefined;
    let closed = false;
    let seq = 0;
    const open = () => {
      ws = new WebSocket(wsUrl("/ws"));
      ws.onopen = () => h.onStatus?.(true);
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.type === "spaces") h.onSpaces(m.spaces);
        if (m.type === "result") h.onResult?.(m);
      };
      ws.onclose = () => {
        h.onStatus?.(false);
        if (!closed) setTimeout(open, 1500); // el servidor se reinició: reconectar
      };
    };
    open();
    return {
      sendAction(action, mode, selectedId) {
        if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "action", seq: ++seq, action, mode, selectedId }));
      },
      close() {
        closed = true;
        ws?.close();
      },
    };
  },
};

export function videoUrl(id: string) {
  return wsUrl(`/ws/video/${encodeURIComponent(id)}`);
}

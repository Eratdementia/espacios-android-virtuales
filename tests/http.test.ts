import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import WebSocket from "ws";
import { allowedPortsFor, createApp, isAllowedOrigin, type VideoSource } from "../server/http.ts";
import type { Space } from "../shared/types.ts";

function fakeManager() {
  const spaces: Space[] = [{ id: "a", name: "Espacio 1", deviceType: "celular", avdName: "espacio_1", status: "apagado" }];
  const calls: string[] = [];
  return {
    calls,
    listSpaces: () => spaces.map((s) => ({ ...s })),
    refresh: async () => {},
    createSpace: async (name: string, deviceType: Space["deviceType"]) => {
      calls.push(`create ${name} ${deviceType}`);
      if (!name.trim()) throw new Error("Escribe un nombre para el espacio.");
      const s: Space = { id: "b", name, deviceType, avdName: "espacio_2", status: "apagado" };
      spaces.push(s);
      return s;
    },
    startSpace: async (id: string) => { calls.push(`start ${id}`); return { warning: "ojo" }; },
    stopSpace: async (id: string) => { calls.push(`stop ${id}`); },
    deleteSpace: async (id: string) => { calls.push(`delete ${id}`); },
    updateSpace: async (id: string, patch: Record<string, unknown>) => {
      calls.push(`update ${id} ${JSON.stringify(patch)}`);
      return { ...spaces[0], ...patch };
    },
  };
}

let server: Server;
let port: number;
let mgr: ReturnType<typeof fakeManager>;
let source: VideoSource | undefined;
beforeEach(async () => {
  mgr = fakeManager();
  source = undefined;
  server = createApp({ manager: mgr, sessionFor: () => source, staticDir: undefined, allowedPorts: () => [port, 5173] });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});
afterEach(async () => { await new Promise((r) => server.close(r)); });

const url = (p: string) => `http://127.0.0.1:${port}${p}`;

describe("isAllowedOrigin", () => {
  it("acepta 127.0.0.1 y localhost del puerto propio y de Vite", () => {
    expect(isAllowedOrigin("http://127.0.0.1:8787", [8787, 5173])).toBe(true);
    expect(isAllowedOrigin("http://localhost:5173", [8787, 5173])).toBe(true);
  });
  it("rechaza otros", () => {
    expect(isAllowedOrigin("http://evil.com", [8787])).toBe(false);
    expect(isAllowedOrigin("http://127.0.0.1:9999", [8787])).toBe(false);
    expect(isAllowedOrigin("https://127.0.0.1:8787", [8787])).toBe(false);
    expect(isAllowedOrigin("null", [8787])).toBe(false);
  });
});

describe("API", () => {
  it("GET /api/spaces lista los espacios", async () => {
    const r = await fetch(url("/api/spaces"));
    expect(r.status).toBe(200);
    expect((await r.json())[0].name).toBe("Espacio 1");
  });

  it("Host ajeno recibe 403", async () => {
    const http = await import("node:http");
    const status = await new Promise<number>((resolve) => {
      http.get({ host: "127.0.0.1", port, path: "/api/spaces", headers: { Host: "evil.com" } }, (res) => resolve(res.statusCode!));
    });
    expect(status).toBe(403);
  });

  it("Origin ajeno recibe 403 y no llama al gestor", async () => {
    const r = await fetch(url("/api/spaces"), {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://evil.com" },
      body: JSON.stringify({ name: "X", deviceType: "celular" }),
    });
    expect(r.status).toBe(403);
    expect(mgr.calls).toEqual([]);
  });

  it("POST /api/spaces crea; errores vuelven como 400 con mensaje", async () => {
    const ok = await fetch(url("/api/spaces"), {
      method: "POST", headers: { "content-type": "application/json", origin: url("") },
      body: JSON.stringify({ name: "Correo", deviceType: "tablet" }),
    });
    expect(ok.status).toBe(201);
    const bad = await fetch(url("/api/spaces"), {
      method: "POST", headers: { "content-type": "application/json", origin: url("") },
      body: JSON.stringify({ name: " ", deviceType: "celular" }),
    });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/nombre/);
  });

  it("start, stop y delete llaman al gestor", async () => {
    const h = { origin: url("") };
    const st = await fetch(url("/api/spaces/a/start"), { method: "POST", headers: h });
    expect(await st.json()).toEqual({ warning: "ojo" });
    await fetch(url("/api/spaces/a/stop"), { method: "POST", headers: h });
    await fetch(url("/api/spaces/a"), { method: "DELETE", headers: h });
    expect(mgr.calls).toEqual(["start a", "stop a", "delete a"]);
  });
});

describe("WebSocket", () => {
  it("con Origin ajeno se rechaza", async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: "http://evil.com" });
    const code = await new Promise((r) => { ws.on("unexpected-response", (_q, res) => r(res.statusCode)); ws.on("open", () => r("abrió")); });
    expect(code).toBe(403);
  });

  it("con Origin propio recibe la lista de espacios al conectar", async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: url("") });
    const msg = await new Promise<string>((r) => ws.on("message", (d) => r(String(d))));
    expect(JSON.parse(msg)).toMatchObject({ type: "spaces", spaces: [{ id: "a" }] });
    ws.close();
  });
});

describe("WebSocket de video", () => {
  it("si la sesión de video termina, se cierra el WebSocket para que el navegador se reconecte", async () => {
    let emit!: (p: Parameters<Parameters<VideoSource["subscribe"]>[0]>[0]) => void;
    source = {
      send: async () => {},
      subscribe(l) {
        emit = l;
        l({ type: "info", info: { codec: "h264", width: 720, height: 1600 } });
        return () => {};
      },
    };
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/video/a`, { origin: url("") });
    await new Promise((r) => ws.on("message", r));
    const closed = new Promise((r) => ws.on("close", r));
    emit({ type: "end" });
    await closed;
    expect(ws.readyState).toBe(WebSocket.CLOSED);
  });
});

describe("WebSocket de audio", () => {
  type AudioL = Parameters<NonNullable<VideoSource["subscribeAudio"]>>[0];
  function audioSource() {
    const st = { listeners: 0, emit: undefined as undefined | AudioL };
    source = {
      send: async () => {},
      subscribe: () => () => {},
      subscribeAudio(l) {
        st.listeners++;
        st.emit = l;
        l({ type: "info", codec: "raw" });
        return () => { st.listeners--; };
      },
    };
    return st;
  }

  it("con Origin ajeno se rechaza", async () => {
    audioSource();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/audio/a`, { origin: "http://evil.com" });
    const code = await new Promise((r) => { ws.on("unexpected-response", (_q, res) => r(res.statusCode)); ws.on("open", () => r("abrió")); });
    expect(code).toBe(403);
  });

  it("reenvía info y paquetes", async () => {
    const st = audioSource();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/audio/a`, { origin: url("") });
    const msgs: { data: Buffer; binary: boolean }[] = [];
    const three = new Promise<void>((r) => ws.on("message", (d, binary) => { msgs.push({ data: d as Buffer, binary }); if (msgs.length === 3) r(); }));
    await new Promise((r) => ws.on("open", r));
    await new Promise((r) => setTimeout(r, 20));
    st.emit!({ type: "config", data: Uint8Array.of(7, 7) });
    st.emit!({ type: "data", pts: 960n, data: Uint8Array.of(1, 2, 3) });
    await three;
    expect(msgs[0].binary).toBe(false);
    expect(JSON.parse(String(msgs[0].data))).toEqual({ type: "info", codec: "raw", format: "s16le", sampleRate: 48000, channels: 2 });
    expect([...msgs[1].data]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 7, 7]);
    expect(msgs[2].data[0]).toBe(1);
    expect(msgs[2].data.readBigUInt64BE(1)).toBe(960n);
    expect([...msgs[2].data.subarray(9)]).toEqual([1, 2, 3]);
    ws.close();
  });

  it("al cerrar el WebSocket de audio se desuscribe", async () => {
    const st = audioSource();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/audio/a`, { origin: url("") });
    await new Promise((r) => ws.on("message", r));
    expect(st.listeners).toBe(1);
    ws.close();
    await new Promise((r) => setTimeout(r, 50));
    expect(st.listeners).toBe(0);
  });

  it("sin sesión (reconectando) cierra con 1012 para reintentar, no dice 'unavailable'", async () => {
    source = undefined;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/audio/a`, { origin: url("") });
    const msgs: string[] = [];
    ws.on("message", (d) => msgs.push(String(d)));
    const code = await new Promise((r) => ws.on("close", (c) => r(c)));
    expect(code).toBe(1012);
    expect(msgs.join()).not.toContain("unavailable");
  });

  it("si la sesión termina, se cierra con 1012", async () => {
    const st = audioSource();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/audio/a`, { origin: url("") });
    await new Promise((r) => ws.on("message", r));
    const code = new Promise((r) => ws.on("close", (c) => r(c)));
    st.emit!({ type: "end" });
    expect(await code).toBe(1012);
  });
});

describe("puertos permitidos", () => {
  it("el puerto de Vite (5173) solo se acepta en modo desarrollo", () => {
    expect(allowedPortsFor(8787, false)).toEqual([8787]);
    expect(allowedPortsFor(8787, true)).toEqual([8787, 5173]);
  });
});

describe("control en modo Solo uno", () => {
  it("solo espera la conexión del espacio destino, no la de los demás", async () => {
    const list: Space[] = [
      { id: "a", name: "A", deviceType: "celular", avdName: "espacio_1", status: "encendido", serial: "emulator-1" },
      { id: "b", name: "B", deviceType: "celular", avdName: "espacio_2", status: "encendido", serial: "emulator-2" },
    ];
    const asked: string[] = [];
    const sent: string[] = [];
    await new Promise((r) => server.close(r));
    server = createApp({
      manager: { ...mgr, listSpaces: () => list },
      sessionFor: (id) => {
        asked.push(id);
        if (id === "b") return new Promise(() => {}); // B se queda abriendo para siempre
        return { send: async () => { sent.push(id); }, subscribe: () => () => {} };
      },
      staticDir: undefined,
      allowedPorts: () => [port, 5173],
    });
    await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: url("") });
    await new Promise((r) => ws.on("message", r));
    ws.send(JSON.stringify({ type: "action", mode: "solo-uno", selectedId: "a", action: { kind: "key", key: "home" } }));
    for (let i = 0; i < 50 && sent.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
    expect(sent).toEqual(["a"]);
    expect(asked).toEqual(["a"]);
    ws.close();
  });
});

describe("PATCH /api/spaces/:id", () => {
  it("edita con Origin propio; Origin ajeno da 403 y no llama al gestor", async () => {
    const bad = await fetch(url("/api/spaces/a"), {
      method: "PATCH", headers: { "content-type": "application/json", origin: "http://evil.com" },
      body: JSON.stringify({ name: "X" }),
    });
    expect(bad.status).toBe(403);
    expect(mgr.calls).toEqual([]);
    const ok = await fetch(url("/api/spaces/a"), {
      method: "PATCH", headers: { "content-type": "application/json", origin: url("") },
      body: JSON.stringify({ name: "Correo", color: "azul", width: 300 }),
    });
    expect(ok.status).toBe(200);
    expect((await ok.json()).name).toBe("Correo");
    expect(mgr.calls).toEqual(['update a {"name":"Correo","color":"azul","width":300}']);
  });
});

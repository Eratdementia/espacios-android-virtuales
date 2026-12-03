import { spawn, type ChildProcess } from "node:child_process";
import { randomInt } from "node:crypto";
import { connect, type Socket } from "node:net";
import { h264ParseConfiguration } from "@yume-chan/scrcpy";
import type { Action } from "../shared/types.ts";
import type { Controller } from "./dispatch.ts";
import type { Tools } from "./sdk.ts";
import {
  encodeKey, encodeResetVideo, encodeSetClipboard, encodeText, encodeTouch, FrameParser, KEYCODES, serverArgs, splitText,
  type VideoPacket,
} from "./scrcpy.ts";

const REMOTE_JAR = "/data/local/tmp/espacios-scrcpy-server.jar";
const INJECT_FAIL = /Could not inject char/;

export interface VideoInfo { width: number; height: number; codec: string }
type Listener = (p: VideoPacket | { type: "info"; info: VideoInfo }) => void;

/** Una conexión scrcpy con un emulador: video H.264 hacia el navegador y control hacia Android. */
export class ScrcpySession implements Controller {
  private proc?: ChildProcess;
  private video?: Socket;
  private control?: Socket;
  private port?: number;
  private parser = new FrameParser();
  private lastConfig?: Uint8Array;
  private listeners = new Set<Listener>();
  private queue: Promise<void> = Promise.resolve();
  private injectFailures = 0;
  private clipSeq = 1n;
  private closed = false;
  info?: VideoInfo;
  onClose?: () => void;

  readonly serial: string;
  private tools: Tools;
  private jarPath: string;
  private exec: (file: string, args: string[]) => Promise<string>;

  constructor(serial: string, tools: Tools, jarPath: string, exec: (file: string, args: string[]) => Promise<string>) {
    this.serial = serial;
    this.tools = tools;
    this.jarPath = jarPath;
    this.exec = exec;
  }

  private adb(...args: string[]) {
    return this.exec(this.tools.adb, ["-s", this.serial, ...args]);
  }

  async start(): Promise<void> {
    const scid = randomInt(1, 0x7fffffff);
    const socketName = `scrcpy_${scid.toString(16).padStart(8, "0")}`;
    await this.adb("push", this.jarPath, REMOTE_JAR);
    this.port = Number((await this.adb("forward", "tcp:0", `localabstract:${socketName}`)).trim());
    if (!this.port) throw new Error("adb forward no devolvió puerto");

    this.proc = spawn(
      this.tools.adb,
      ["-s", this.serial, "shell", `CLASSPATH=${REMOTE_JAR}`, "app_process", "/", "com.genymobile.scrcpy.Server", ...serverArgs(scid)],
      { env: this.tools.env, stdio: ["ignore", "pipe", "pipe"] },
    );
    const onLog = (d: Buffer) => {
      const s = d.toString();
      const n = s.split("\n").filter((l) => INJECT_FAIL.test(l)).length;
      this.injectFailures += n;
    };
    this.proc.stdout?.on("data", onLog);
    this.proc.stderr?.on("data", onLog);
    this.proc.on("exit", () => this.close());

    this.video = await this.connectWithRetry();
    this.video.on("data", (chunk) => this.onVideo(chunk as Buffer));
    this.video.on("close", () => this.close());
    this.control = await this.connectWithRetry(false);
    this.control.on("data", () => {}); // mensajes del dispositivo (portapapeles): se ignoran
    this.control.on("close", () => this.close());
  }

  /** Con túnel directo, adb acepta y cierra hasta que el servidor escucha: se reintenta. */
  private async connectWithRetry(expectDummy = true): Promise<Socket> {
    const end = Date.now() + 10_000;
    for (;;) {
      if (this.closed) throw new Error("Sesión cerrada");
      try {
        return await new Promise<Socket>((resolve, reject) => {
          const s = connect(this.port!, "127.0.0.1");
          s.once("error", reject);
          s.once("connect", () => {
            if (!expectDummy) return resolve(s);
            s.once("data", (d) => {
              s.removeListener("error", reject);
              this.onVideo(d as Buffer); // incluye el byte inicial
              resolve(s);
            });
            s.once("close", () => reject(new Error("cerrado antes de datos")));
          });
        });
      } catch (e) {
        if (Date.now() > end) throw e;
        await new Promise((r) => setTimeout(r, 150));
      }
    }
  }

  private onVideo(chunk: Buffer) {
    const before = this.parser.codec;
    const packets = this.parser.push(chunk);
    if (!before && this.parser.codec) {
      this.info = { ...this.parser.codec };
      this.emit({ type: "info", info: this.info });
    }
    for (const p of packets) {
      if (p.type === "config") {
        this.lastConfig = p.data;
        try {
          const c = h264ParseConfiguration(p.data);
          if (this.info && (c.croppedWidth !== this.info.width || c.croppedHeight !== this.info.height)) {
            this.info = { ...this.info, width: c.croppedWidth, height: c.croppedHeight };
            this.emit({ type: "info", info: this.info });
          }
        } catch { /* configuración no reconocida: se conserva el tamaño anterior */ }
      }
      this.emit(p);
    }
  }

  private emit(p: Parameters<Listener>[0]) {
    for (const l of this.listeners) l(p);
  }

  /** Un visor nuevo recibe tamaño y configuración, y se pide un fotograma completo. */
  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    if (this.info) l({ type: "info", info: this.info });
    if (this.lastConfig) l({ type: "config", data: this.lastConfig });
    this.write(encodeResetVideo()).catch(() => {});
    return () => this.listeners.delete(l);
  }

  private write(b: Uint8Array): Promise<void> {
    const c = this.control;
    if (!c || this.closed) return Promise.reject(new Error("La pantalla de este espacio no está conectada."));
    return new Promise((resolve, reject) => c.write(b, (err) => (err ? reject(err) : resolve())));
  }

  /** Las acciones se encolan para conservar el orden (deslizamientos, texto). */
  send(action: Action): Promise<void> {
    const run = async () => {
      if (action.kind === "touch") {
        if (!this.info) throw new Error("La pantalla aún no está lista.");
        await this.write(encodeTouch(action.phase, action.x, action.y, this.info.width, this.info.height));
      } else if (action.kind === "key") {
        for (const m of encodeKey(KEYCODES[action.key])) await this.write(m);
      } else {
        await this.typeText(action.text);
      }
    };
    const p = this.queue.then(run);
    this.queue = p.catch(() => {});
    return p;
  }

  /** ASCII por inyección directa; cada carácter no ASCII se intenta inyectar y, si Android lo rechaza, se pega. */
  private async typeText(text: string) {
    let ascii = "";
    const flush = async () => {
      for (const part of splitText(ascii)) await this.write(encodeText(part));
      ascii = "";
    };
    for (const ch of text) {
      if (ch.charCodeAt(0) < 128) { ascii += ch; continue; }
      await flush();
      const before = this.injectFailures;
      await this.write(encodeText(ch));
      await new Promise((r) => setTimeout(r, 120));
      if (this.injectFailures > before) {
        await this.write(encodeSetClipboard(ch, this.clipSeq++));
        await new Promise((r) => setTimeout(r, 60));
      }
    }
    await flush();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.video?.destroy();
    this.control?.destroy();
    this.proc?.kill();
    if (this.port) this.exec(this.tools.adb, ["-s", this.serial, "forward", "--remove", `tcp:${this.port}`]).catch(() => {});
    this.listeners.clear();
    this.onClose?.();
  }

  get isClosed() {
    return this.closed;
  }
}

/** Una sesión por espacio encendido; se abre al encender y se cierra al apagar. */
export class Sessions {
  private map = new Map<string, { serial: string; session?: ScrcpySession; starting?: Promise<ScrcpySession> }>();
  private tools: Tools;
  private jarPath: string;
  private exec: (file: string, args: string[]) => Promise<string>;
  private log: (msg: string) => void;

  constructor(tools: Tools, jarPath: string, exec: (file: string, args: string[]) => Promise<string>, log: (msg: string) => void = console.error) {
    this.tools = tools;
    this.jarPath = jarPath;
    this.exec = exec;
    this.log = log;
  }

  get(spaceId: string): ScrcpySession | undefined {
    const e = this.map.get(spaceId);
    return e?.session && !e.session.isClosed ? e.session : undefined;
  }

  /** Sincroniza con la lista de espacios: abre para encendidos, cierra para los demás. */
  sync(spaces: { id: string; status: string; serial?: string }[]) {
    for (const s of spaces) {
      const e = this.map.get(s.id);
      if (s.status === "encendido" && s.serial) {
        if (e && e.serial === s.serial && (e.starting || (e.session && !e.session.isClosed))) continue;
        e?.session?.close();
        this.open(s.id, s.serial);
      } else if (e) {
        e.session?.close();
        this.map.delete(s.id);
      }
    }
    for (const id of [...this.map.keys()]) if (!spaces.some((s) => s.id === id)) { this.map.get(id)?.session?.close(); this.map.delete(id); }
  }

  private open(id: string, serial: string, attempt = 1) {
    const session = new ScrcpySession(serial, this.tools, this.jarPath, this.exec);
    const entry: { serial: string; session?: ScrcpySession; starting?: Promise<ScrcpySession> } = { serial };
    entry.starting = session.start().then(() => session);
    this.map.set(id, entry);
    entry.starting
      .then(() => {
        entry.session = session;
        entry.starting = undefined;
        session.onClose = () => {
          // Si se cae mientras el espacio sigue encendido, se reintenta una vez.
          if (this.map.get(id) === entry && attempt < 3) setTimeout(() => this.map.get(id) === entry && this.open(id, serial, attempt + 1), 1000);
        };
      })
      .catch((e) => {
        this.log(`scrcpy ${serial}: ${(e as Error).message}`);
        session.close();
        entry.starting = undefined;
        if (this.map.get(id) === entry && attempt < 3) setTimeout(() => this.map.get(id) === entry && this.open(id, serial, attempt + 1), 2000);
      });
  }

  async waitFor(spaceId: string): Promise<ScrcpySession | undefined> {
    const e = this.map.get(spaceId);
    if (!e) return undefined;
    if (e.starting) await e.starting.catch(() => {});
    return this.get(spaceId);
  }

  closeAll() {
    for (const e of this.map.values()) e.session?.close();
    this.map.clear();
  }
}

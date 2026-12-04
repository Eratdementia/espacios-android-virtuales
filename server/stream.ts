import { spawn, type ChildProcess } from "node:child_process";
import { randomInt } from "node:crypto";
import { connect, type Socket } from "node:net";
import { h264ParseConfiguration } from "@yume-chan/scrcpy";
import type { Action } from "../shared/types.ts";
import type { Controller } from "./dispatch.ts";
import type { Tools } from "./sdk.ts";
import {
  AudioParser, encodeKey, encodeResetVideo, encodeSetClipboard, encodeText, encodeTouch, FrameParser, KEYCODES, serverArgs, splitText,
  type AudioPacket, type VideoPacket,
} from "./scrcpy.ts";

const REMOTE_JAR = "/data/local/tmp/espacios-scrcpy-server.jar";
const INJECT_FAIL = /Could not inject char/;

export interface VideoInfo { width: number; height: number; codec: string }
type Listener = (p: VideoPacket | { type: "info"; info: VideoInfo } | { type: "end" }) => void;
export type AudioEvent = { type: "info"; codec: "opus" } | { type: "unavailable" } | AudioPacket | { type: "end" };
type AudioListener = (e: AudioEvent) => void;

/** Una conexión scrcpy con un emulador: video H.264 hacia el navegador y control hacia Android. */
export class ScrcpySession implements Controller {
  private proc?: ChildProcess;
  private video?: Socket;
  private control?: Socket;
  private audio?: Socket;
  private audioParser = new AudioParser();
  private audioConfig?: Uint8Array;
  private audioUnavailable = false;
  private audioListeners = new Set<AudioListener>();
  private port?: number;
  private parser = new FrameParser();
  private lastConfig?: Uint8Array;
  private gotFrame = false; // la captura ya empezó
  private listeners = new Set<Listener>();
  private queue: Promise<void> = Promise.resolve();
  private injectFailures = 0;
  private clipSeq = 1n;
  private closed = false;
  private logTail: string[] = [];
  closeReason = "";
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
      this.logTail = [...this.logTail, ...s.split("\n").filter((l) => l.trim())].slice(-6);
      const n = s.split("\n").filter((l) => INJECT_FAIL.test(l)).length;
      this.injectFailures += n;
    };
    this.proc.stdout?.on("data", onLog);
    this.proc.stderr?.on("data", onLog);
    this.proc.on("exit", (code) => this.close(`scrcpy terminó (código ${code})`));

    this.video = await this.connectWithRetry();
    this.video.on("data", (chunk) => this.onVideo(chunk as Buffer));
    this.video.on("close", () => this.close("se cerró el video"));
    // Orden de scrcpy con túnel directo: video, audio, control.
    this.audio = await this.connectWithRetry(false);
    this.audio.on("data", (chunk) => this.onAudio(chunk as Buffer));
    this.audio.on("error", () => {});
    this.audio.on("close", () => this.markAudioUnavailable()); // sin audio, video y control siguen
    this.control = await this.connectWithRetry(false);
    this.control.on("data", () => {}); // mensajes del dispositivo (portapapeles): se ignoran
    this.control.on("close", () => this.close("se cerró el control"));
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
      if (p.type === "data") this.gotFrame = true;
      this.emit(p);
    }
  }

  private onAudio(chunk: Buffer) {
    const before = this.audioParser.codec;
    const packets = this.audioParser.push(chunk);
    const codec = this.audioParser.codec;
    if (!before && codec) {
      if (codec === "opus") this.emitAudio({ type: "info", codec: "opus" });
      else return this.markAudioUnavailable();
    }
    for (const p of packets) {
      if (p.type === "config") this.audioConfig = p.data;
      this.emitAudio(p);
    }
  }

  private markAudioUnavailable() {
    if (this.audioUnavailable || this.closed) return;
    this.audioUnavailable = true;
    this.emitAudio({ type: "unavailable" });
  }

  private emitAudio(e: AudioEvent) {
    for (const l of this.audioListeners) l(e);
  }

  /** Un oyente nuevo recibe el códec y la última configuración (o que no hay audio). */
  subscribeAudio(l: AudioListener): () => void {
    this.audioListeners.add(l);
    if (this.audioUnavailable) l({ type: "unavailable" });
    else if (this.audioParser.codec === "opus") {
      l({ type: "info", codec: "opus" });
      if (this.audioConfig) l({ type: "config", data: this.audioConfig });
    }
    return () => this.audioListeners.delete(l);
  }

  private emit(p: Parameters<Listener>[0]) {
    for (const l of this.listeners) l(p);
  }

  /** Un visor nuevo recibe tamaño y configuración, y se pide un fotograma completo. */
  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    if (this.info) l({ type: "info", info: this.info });
    if (this.lastConfig) l({ type: "config", data: this.lastConfig });
    // scrcpy 3.3.3 se cae (NullPointerException) si se reinicia antes de que empiece la captura;
    // en ese caso el primer fotograma completo llegará solo.
    if (this.gotFrame) this.write(encodeResetVideo()).catch(() => {});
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

  close(reason = "cerrada por el panel") {
    if (this.closed) return;
    this.closed = true;
    this.closeReason = `${reason}${this.logTail.length ? " | " + this.logTail.join(" / ") : ""}`;
    this.video?.destroy();
    this.audio?.destroy();
    this.control?.destroy();
    this.proc?.kill();
    if (this.port) this.exec(this.tools.adb, ["-s", this.serial, "forward", "--remove", `tcp:${this.port}`]).catch(() => {});
    this.emit({ type: "end" });
    this.listeners.clear();
    this.emitAudio({ type: "end" });
    this.audioListeners.clear();
    this.onClose?.();
  }

  get isClosed() {
    return this.closed;
  }
}

/** Lo que Sessions necesita de una sesión (permite probarla sin dispositivo). */
export interface SessionLike {
  start(): Promise<void>;
  close(reason?: string): void;
  onClose?: () => void;
  readonly isClosed: boolean;
  closeReason: string;
}

type Entry = { serial: string; session?: ScrcpySession; starting?: Promise<unknown> };

const STABLE_MS = 30_000; // una conexión que duró esto se considera sana
const MAX_QUICK_FAILS = 3;

/** Una sesión por espacio encendido; se abre al encender, se reabre si se corta y se cierra al apagar. */
export class Sessions {
  private map = new Map<string, Entry>();
  private makeSession: (serial: string) => SessionLike;
  private log: (msg: string) => void;

  constructor(
    tools: Tools,
    jarPath: string,
    exec: (file: string, args: string[]) => Promise<string>,
    log: (msg: string) => void = console.error,
    makeSession?: (serial: string) => SessionLike,
  ) {
    this.log = log;
    this.makeSession = makeSession ?? ((serial) => new ScrcpySession(serial, tools, jarPath, exec));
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
        this.map.delete(s.id);
        e?.session?.close();
        this.open(s.id, s.serial, 1);
      } else if (e) {
        this.map.delete(s.id);
        e.session?.close();
      }
    }
    for (const id of [...this.map.keys()])
      if (!spaces.some((s) => s.id === id)) {
        const e = this.map.get(id);
        this.map.delete(id);
        e?.session?.close();
      }
  }

  /** quickFails: cortes seguidos sin haber funcionado un rato; al llegar al máximo se deja de reintentar. */
  private open(id: string, serial: string, quickFails: number) {
    const session = this.makeSession(serial);
    const entry: Entry = { serial };
    this.map.set(id, entry);
    const retry = (fails: number, delay: number) => {
      if (fails >= MAX_QUICK_FAILS) {
        this.log(`scrcpy ${serial}: demasiados cortes seguidos; la pantalla queda sin conexión hasta apagar y encender.`);
        return;
      }
      setTimeout(() => this.map.get(id) === entry && this.open(id, serial, fails + 1), delay);
    };
    entry.starting = session.start().then(
      () => {
        const openedAt = Date.now();
        entry.session = session as ScrcpySession;
        entry.starting = undefined;
        session.onClose = () => {
          if (this.map.get(id) !== entry) return; // cierre pedido por el panel
          this.log(`scrcpy ${serial}: la conexión se cerró (${session.closeReason}); se reabre`);
          retry(Date.now() - openedAt >= STABLE_MS ? 0 : quickFails, 1000);
        };
      },
      (e) => {
        this.log(`scrcpy ${serial}: ${(e as Error).message}`);
        session.onClose = undefined;
        session.close();
        entry.starting = undefined;
        if (this.map.get(id) === entry) retry(quickFails, 2000);
      },
    );
  }

  async waitFor(spaceId: string): Promise<ScrcpySession | undefined> {
    const e = this.map.get(spaceId);
    if (!e) return undefined;
    if (e.starting) await e.starting.catch(() => {});
    return this.get(spaceId);
  }

  closeAll() {
    const all = [...this.map.values()];
    this.map.clear();
    for (const e of all) e.session?.close();
  }
}

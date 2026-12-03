import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import type { DeviceType, Space } from "../shared/types.ts";
import { deviceProfile, SYSTEM_IMAGE, type Tools } from "./sdk.ts";
import { isOwnAvd, loadSpaces, newAvdName, saveSpaces } from "./store.ts";

export const MIN_FREE_GB = 8;
export const COMFORT_MAX_ON = 4;
const NAME_MAX = 40;

export interface Proc {
  onExit(cb: (code: number | null) => void): void;
  kill(): void;
}

export interface SpacesDeps {
  file: string;
  tools: Tools;
  exec(file: string, args: string[], input?: string): Promise<string>;
  launch(avdName: string): Proc;
  freeDiskGB(): Promise<number>;
  patchAvdConfig(avdName: string, t: DeviceType): Promise<void>;
  sleep(ms: number): Promise<void>;
  newId?: () => string;
  bootTimeoutMs?: number;
  onChange?: (spaces: Space[]) => void;
}

export function createSpaces(deps: SpacesDeps) {
  const { tools } = deps;
  const newId = deps.newId ?? randomUUID;
  const bootTimeout = deps.bootTimeoutMs ?? 180_000;
  const fileExisted = existsSync(deps.file);
  const spaces: Space[] = loadSpaces(deps.file);
  const procs = new Map<string, Proc>(); // id -> proceso lanzado por este servidor
  const stopping = new Set<string>();
  const busy = new Set<string>(); // evita operaciones simultáneas sobre el mismo espacio

  const changed = () => deps.onChange?.(listSpaces());
  const persist = () => saveSpaces(deps.file, spaces);
  const find = (id: string) => {
    const s = spaces.find((x) => x.id === id);
    if (!s) throw new Error("Ese espacio no existe.");
    return s;
  };
  const set = (s: Space, patch: Partial<Space>) => {
    Object.assign(s, patch);
    for (const k of Object.keys(patch) as (keyof Space)[]) if (patch[k] === undefined) delete s[k];
    changed();
  };

  function listSpaces(): Space[] {
    return spaces.map((s) => ({ ...s }));
  }

  async function adbSerials(): Promise<string[]> {
    const out = await deps.exec(tools.adb, ["devices"]);
    return out
      .split("\n")
      .map((l) => l.trim().split(/\s+/))
      .filter(([serial, state]) => /^emulator-\d+$/.test(serial ?? "") && state === "device")
      .map(([serial]) => serial);
  }

  async function avdNameOf(serial: string): Promise<string | undefined> {
    try {
      const out = await deps.exec(tools.adb, ["-s", serial, "emu", "avd", "name"]);
      return out.split(/\r?\n/)[0]?.trim();
    } catch {
      return undefined;
    }
  }

  /** Mapa avdName -> serial de los emuladores vivos que son nuestros. */
  async function running(): Promise<Map<string, string>> {
    const m = new Map<string, string>();
    for (const serial of await adbSerials()) {
      const avd = await avdNameOf(serial);
      if (avd && isOwnAvd(avd)) m.set(avd, serial);
    }
    return m;
  }

  /** Reconoce emuladores ya encendidos (por ejemplo tras reiniciar el servidor). */
  async function refresh(): Promise<void> {
    const live = await running();
    for (const s of spaces) {
      if (busy.has(s.id)) continue;
      const serial = live.get(s.avdName);
      if (serial && (s.status !== "encendido" || s.serial !== serial)) set(s, { status: "encendido", serial, error: undefined });
      else if (!serial && s.status === "encendido") set(s, { status: "apagado", serial: undefined });
    }
  }

  async function ensureFirstSpace(): Promise<void> {
    if (fileExisted || spaces.length > 0) return;
    await createSpace("Espacio 1", "celular");
  }

  async function createSpace(name: string, deviceType: DeviceType): Promise<Space> {
    const clean = name.trim();
    if (!clean) throw new Error("Escribe un nombre para el espacio.");
    if (clean.length > NAME_MAX) throw new Error(`El nombre puede tener como máximo ${NAME_MAX} letras.`);
    if (deviceType !== "celular" && deviceType !== "tablet") throw new Error("Tipo no válido.");
    const free = await deps.freeDiskGB();
    if (free < MIN_FREE_GB)
      throw new Error(`Espacio en disco insuficiente: hay ${free.toFixed(1)} GB libres y se necesitan al menos ${MIN_FREE_GB} GB.`);

    const existing = (await deps.exec(tools.emulator, ["-list-avds"])).split("\n").map((l) => l.trim());
    const avdName = newAvdName([...existing, ...spaces.map((s) => s.avdName)]);
    try {
      await deps.exec(tools.avdmanager, ["create", "avd", "-n", avdName, "-k", SYSTEM_IMAGE, "-d", deviceProfile(deviceType)], "no\n");
      await deps.patchAvdConfig(avdName, deviceType);
    } catch (e) {
      // No dejar un AVD a medias.
      await deps.exec(tools.avdmanager, ["delete", "avd", "-n", avdName]).catch(() => {});
      throw new Error(`No se pudo crear el espacio: ${(e as Error).message}`);
    }
    const s: Space = { id: newId(), name: clean, deviceType, avdName, status: "apagado" };
    spaces.push(s);
    persist();
    changed();
    return { ...s };
  }

  async function waitFor(check: () => Promise<boolean>, timeoutMs: number, stepMs = 1000): Promise<boolean> {
    const end = Date.now() + timeoutMs;
    for (;;) {
      if (await check().catch(() => false)) return true;
      if (Date.now() >= end) return false;
      await deps.sleep(stepMs);
    }
  }

  async function startSpace(id: string): Promise<{ warning?: string }> {
    const s = find(id);
    if (busy.has(id)) throw new Error("Ese espacio ya está cambiando de estado.");
    if (s.status === "encendido" || s.status === "encendiendo") return {};
    // ¿Ya estaba encendido por fuera (servidor reiniciado)?
    const pre = (await running()).get(s.avdName);
    if (pre) {
      set(s, { status: "encendido", serial: pre, error: undefined });
      return {};
    }

    const onCount = spaces.filter((x) => x.status === "encendido" || x.status === "encendiendo").length + 1;
    const warning =
      onCount > COMFORT_MAX_ON
        ? `Hay ${onCount} espacios encendidos. Con 16 GB de memoria la Mac puede ir lenta; apaga alguno si notas tirones.`
        : undefined;

    busy.add(id);
    set(s, { status: "encendiendo", serial: undefined, error: undefined });
    const proc = deps.launch(s.avdName);
    procs.set(id, proc);
    let exited = false;
    proc.onExit((code) => {
      exited = true;
      if (procs.get(id) !== proc) return;
      procs.delete(id);
      const wanted = stopping.has(id);
      stopping.delete(id);
      if (wanted || code === 0) set(s, { status: "apagado", serial: undefined });
      else set(s, { status: "error", serial: undefined, error: "El emulador se cerró de forma inesperada." });
    });

    try {
      let serial: string | undefined;
      const found = await waitFor(async () => {
        if (exited) return true;
        serial = (await running()).get(s.avdName);
        return !!serial;
      }, bootTimeout);
      if (exited) throw new Error("El emulador se cerró al arrancar.");
      if (!found || !serial) throw new Error("El emulador no apareció a tiempo.");
      const sn = serial;
      const booted = await waitFor(
        async () => !exited && (await deps.exec(tools.adb, ["-s", sn, "shell", "getprop", "sys.boot_completed"])).trim() === "1",
        bootTimeout,
      );
      if (exited) throw new Error("El emulador se cerró al arrancar.");
      if (!booted) throw new Error("Android no terminó de arrancar a tiempo.");
      set(s, { status: "encendido", serial: sn });
      return { warning };
    } catch (e) {
      const msg = (e as Error).message;
      stopping.add(id);
      proc.kill();
      procs.delete(id);
      set(s, { status: "error", serial: undefined, error: msg });
      throw new Error(msg);
    } finally {
      busy.delete(id);
    }
  }

  async function stopSpace(id: string): Promise<void> {
    const s = find(id);
    if (busy.has(id)) throw new Error("Ese espacio ya está cambiando de estado.");
    busy.add(id);
    try {
      const serial = s.serial ?? (await running()).get(s.avdName);
      if (serial) {
        stopping.add(id);
        await deps.exec(tools.adb, ["-s", serial, "emu", "kill"]).catch(() => {});
        const gone = await waitFor(async () => !(await adbSerials()).includes(serial), 30_000, 500);
        if (!gone) procs.get(id)?.kill();
      }
      procs.delete(id);
      stopping.delete(id);
      set(s, { status: "apagado", serial: undefined, error: undefined });
    } finally {
      busy.delete(id);
    }
  }

  async function deleteAvd(avdName: string): Promise<void> {
    if (!isOwnAvd(avdName)) throw new Error(`"${avdName}" no es un espacio propio; no se borra.`);
    await deps.exec(tools.avdmanager, ["delete", "avd", "-n", avdName]);
  }

  async function deleteSpace(id: string): Promise<void> {
    const s = find(id);
    if (!isOwnAvd(s.avdName)) throw new Error(`"${s.avdName}" no es un espacio propio; no se borra.`);
    if (s.status !== "apagado" || (await running()).has(s.avdName)) await stopSpace(id);
    busy.add(id);
    try {
      const all = (await deps.exec(tools.emulator, ["-list-avds"])).split("\n").map((l) => l.trim());
      if (all.includes(s.avdName)) await deleteAvd(s.avdName);
      spaces.splice(spaces.indexOf(s), 1);
      persist();
      changed();
    } finally {
      busy.delete(id);
    }
  }

  return { listSpaces, refresh, ensureFirstSpace, createSpace, startSpace, stopSpace, deleteSpace, deleteAvd };
}

export type SpacesManager = ReturnType<typeof createSpaces>;

import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { isSpaceColor, WIDTH_MAX, WIDTH_MIN, type DeviceType, type Space, type SpaceColor } from "../shared/types.ts";
import { deviceProfile, SYSTEM_IMAGE, type Tools } from "./sdk.ts";
import { isOwnAvd, loadSpaces, newAvdName, saveSpaces } from "./store.ts";

export const MIN_FREE_GB = 8;
/** Al encender, el emulador puede escribir varios GB (datos e instantánea). */
export const START_WARN_GB = 8;
export const START_MIN_GB = 3;
export const COMFORT_MAX_ON = 4;
export const MISSES_TO_OFF = 2;
const NAME_MAX = 40;

/** Misma regla al crear y al renombrar: se recorta, no vacío, 40 como máximo. */
function cleanName(name: unknown): string {
  const clean = typeof name === "string" ? name.trim() : "";
  if (!clean) throw new Error("Escribe un nombre para el espacio.");
  if (clean.length > NAME_MAX) throw new Error(`El nombre puede tener como máximo ${NAME_MAX} letras.`);
  return clean;
}

export interface SpacePatch {
  name?: string;
  color?: SpaceColor;
  width?: number;
}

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
  stopTimeoutMs?: number;
  onChange?: (spaces: Space[]) => void;
}

export function createSpaces(deps: SpacesDeps) {
  const { tools } = deps;
  const newId = deps.newId ?? randomUUID;
  const bootTimeout = deps.bootTimeoutMs ?? 180_000;
  const stopTimeout = deps.stopTimeoutMs ?? 30_000;
  let createChain: Promise<unknown> = Promise.resolve(); // las creaciones van de una en una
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
  // Una consulta a adb puede fallar de forma puntual: solo se da por apagado tras MISSES_TO_OFF fallos seguidos.
  const misses = new Map<string, number>();
  async function refresh(): Promise<void> {
    const live = await running();
    for (const s of spaces) {
      if (busy.has(s.id)) continue;
      const serial = live.get(s.avdName);
      if (serial) {
        misses.delete(s.id);
        if (s.status !== "encendido" || s.serial !== serial) set(s, { status: "encendido", serial, error: undefined });
      } else if (s.status === "encendido") {
        const n = (misses.get(s.id) ?? 0) + 1;
        if (n < MISSES_TO_OFF) misses.set(s.id, n);
        else {
          misses.delete(s.id);
          set(s, { status: "apagado", serial: undefined });
        }
      } else misses.delete(s.id);
    }
  }

  async function ensureFirstSpace(): Promise<void> {
    if (fileExisted || spaces.length > 0) return;
    await createSpace("Espacio 1", "celular");
  }

  function createSpace(name: string, deviceType: DeviceType): Promise<Space> {
    const run = createChain.then(() => createSpaceNow(name, deviceType));
    createChain = run.catch(() => {});
    return run;
  }

  async function createSpaceNow(name: string, deviceType: DeviceType): Promise<Space> {
    const clean = cleanName(name);
    if (deviceType !== "celular" && deviceType !== "tablet") throw new Error("Tipo no válido.");
    const free = await deps.freeDiskGB();
    if (free < MIN_FREE_GB)
      throw new Error(`Espacio en disco insuficiente: hay ${free.toFixed(1)} GB libres y se necesitan al menos ${MIN_FREE_GB} GB.`);

    const existing = (await deps.exec(tools.emulator, ["-list-avds"])).split("\n").map((l) => l.trim());
    const avdName = newAvdName([...existing, ...spaces.map((s) => s.avdName)]);
    let created = false;
    try {
      await deps.exec(tools.avdmanager, ["create", "avd", "-n", avdName, "-k", SYSTEM_IMAGE, "-d", deviceProfile(deviceType)], "no\n");
      created = true;
      await deps.patchAvdConfig(avdName, deviceType);
    } catch (e) {
      // No dejar un AVD a medias, pero solo si lo creó esta petición.
      if (created) await deps.exec(tools.avdmanager, ["delete", "avd", "-n", avdName]).catch(() => {});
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
    busy.add(id); // antes de cualquier espera: dos "encender" seguidos no lanzan dos emuladores
    try {
      // ¿Ya estaba encendido por fuera (servidor reiniciado)?
      const pre = (await running()).get(s.avdName);
      if (pre) {
        set(s, { status: "encendido", serial: pre, error: undefined, warning: undefined });
        return {};
      }
      const free = await deps.freeDiskGB();
      if (free < START_MIN_GB)
        throw new Error(`Espacio en disco insuficiente para encender: hay ${free.toFixed(1)} GB libres. Libera espacio y vuelve a intentarlo.`);
      const notes: string[] = [];
      const onCount = spaces.filter((x) => x.status === "encendido" || x.status === "encendiendo").length + 1;
      if (onCount > COMFORT_MAX_ON)
        notes.push(`Hay ${onCount} espacios encendidos. Con 16 GB de memoria la Mac puede ir lenta; apaga alguno si notas tirones.`);
      if (free < START_WARN_GB) notes.push(`Queda poco disco (${free.toFixed(1)} GB libres); el espacio puede crecer varios GB.`);
      const warning = notes.length ? notes.join(" ") : undefined;
      return await launchAndWait(s, warning);
    } catch (e) {
      if (s.status !== "error") set(s, { error: (e as Error).message });
      throw e;
    } finally {
      busy.delete(id);
    }
  }

  async function launchAndWait(s: Space, warning: string | undefined): Promise<{ warning?: string }> {
    const id = s.id;
    set(s, { status: "encendiendo", serial: undefined, error: undefined, warning });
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
    }
  }

  async function stopSpace(id: string): Promise<void> {
    const s = find(id);
    if (busy.has(id)) throw new Error("Ese espacio ya está cambiando de estado.");
    busy.add(id);
    try {
      await stopNow(s);
    } finally {
      busy.delete(id);
    }
  }

  /** Apaga y confirma que adb ya no lo ve; si no lo consigue, lanza error (y nada se borra). */
  async function stopNow(s: Space): Promise<void> {
    const id = s.id;
    const serial = s.serial ?? (await running()).get(s.avdName);
    if (serial) {
      stopping.add(id);
      const gone = () => waitFor(async () => !(await adbSerials()).includes(serial), stopTimeout, 500);
      await deps.exec(tools.adb, ["-s", serial, "emu", "kill"]).catch(() => {});
      let ok = await gone();
      if (!ok && procs.get(id)) {
        procs.get(id)!.kill();
        ok = await gone();
      }
      if (!ok) {
        stopping.delete(id);
        throw new Error("No se pudo apagar el emulador. Ciérralo desde el Monitor de Actividad (qemu-system) y vuelve a intentarlo.");
      }
    }
    procs.delete(id);
    stopping.delete(id);
    set(s, { status: "apagado", serial: undefined, error: undefined, warning: undefined });
  }

  async function deleteAvd(avdName: string): Promise<void> {
    if (!isOwnAvd(avdName)) throw new Error(`"${avdName}" no es un espacio propio; no se borra.`);
    await deps.exec(tools.avdmanager, ["delete", "avd", "-n", avdName]);
  }

  async function deleteSpace(id: string): Promise<void> {
    const s = find(id);
    if (!isOwnAvd(s.avdName)) throw new Error(`"${s.avdName}" no es un espacio propio; no se borra.`);
    if (busy.has(id)) throw new Error("Ese espacio ya está cambiando de estado.");
    busy.add(id);
    try {
      // Si no se puede apagar, stopNow lanza error y no se borra nada.
      if (s.status !== "apagado" || (await running()).has(s.avdName)) await stopNow(s);
      const all = (await deps.exec(tools.emulator, ["-list-avds"])).split("\n").map((l) => l.trim());
      if (all.includes(s.avdName)) await deleteAvd(s.avdName);
      spaces.splice(spaces.indexOf(s), 1);
      persist();
      changed();
    } finally {
      busy.delete(id);
    }
  }

  /** Solo cambia la etiqueta, el color y el ancho: nunca ejecuta comandos ni toca el AVD. */
  async function updateSpace(id: string, patch: SpacePatch): Promise<Space> {
    const s = find(id);
    const next: Partial<Space> = {};
    if (patch.name !== undefined) next.name = cleanName(patch.name);
    if (patch.color !== undefined) {
      if (!isSpaceColor(patch.color)) throw new Error("Color no válido.");
      next.color = patch.color;
    }
    if (patch.width !== undefined) {
      if (typeof patch.width !== "number" || !Number.isFinite(patch.width)) throw new Error("Ancho no válido.");
      next.width = Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, Math.round(patch.width)));
    }
    Object.assign(s, next);
    persist();
    changed();
    return { ...s };
  }

  return { listSpaces, refresh, ensureFirstSpace, createSpace, startSpace, stopSpace, deleteSpace, deleteAvd, updateSpace };
}

export type SpacesManager = ReturnType<typeof createSpaces>;

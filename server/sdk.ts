import { exec as execShell, execFile, spawn } from "node:child_process";
import { statfs } from "node:fs/promises";
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, posix, win32 } from "node:path";
import type { DeviceType } from "../shared/types.ts";

/** Imagen de Android 15 con Play Store para la arquitectura de esta computadora. */
export function systemImage(platform: NodeJS.Platform = process.platform, arch: string = process.arch): string {
  const abi = platform === "darwin" && arch === "arm64" ? "arm64-v8a" : "x86_64";
  return `system-images;android-35;google_apis_playstore;${abi}`;
}

export const SYSTEM_IMAGE = systemImage();
export const RAM_MB = 2048;
export const CORES = 2;

export interface Tools {
  adb: string;
  emulator: string;
  avdmanager: string;
  avdHome: string;
  env: NodeJS.ProcessEnv;
}

/** Rutas del SDK de Android en Mac (ver docs/spike.md) o en Windows. */
export function defaultTools(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
): Tools {
  if (platform === "win32") {
    const p = win32;
    const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT || p.join(env.LOCALAPPDATA || p.join(home, "AppData", "Local"), "Android", "Sdk");
    return {
      adb: p.join(sdk, "platform-tools", "adb.exe"),
      emulator: p.join(sdk, "emulator", "emulator.exe"),
      avdmanager: env.AVDMANAGER || p.join(sdk, "cmdline-tools", "latest", "bin", "avdmanager.bat"),
      avdHome: p.join(home, ".android", "avd"),
      env: { ...env, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk },
    };
  }
  const p = posix;
  const sdk = env.ANDROID_HOME || p.join(home, "Library/Android/sdk");
  return {
    adb: p.join(sdk, "platform-tools/adb"),
    emulator: p.join(sdk, "emulator/emulator"),
    // avdmanager de Homebrew: ignora --sdk_root; se le indica el SDK con AVDMANAGER_OPTS.
    avdmanager: env.AVDMANAGER || "/opt/homebrew/bin/avdmanager",
    avdHome: p.join(home, ".android/avd"),
    env: {
      ...env,
      ANDROID_HOME: sdk,
      ANDROID_SDK_ROOT: sdk,
      AVDMANAGER_OPTS: `-Dcom.android.sdkmanager.toolsdir=${p.join(sdk, "cmdline-tools/latest")}`,
    },
  };
}

/** QuÃ© decirle al usuario si un emulador no se deja apagar. */
export function stopHint(platform: NodeJS.Platform = process.platform): string {
  return platform === "win32"
    ? "CiÃ©rralo desde el Administrador de tareas (qemu-system-x86_64) y vuelve a intentarlo."
    : "CiÃ©rralo desde el Monitor de Actividad (qemu-system) y vuelve a intentarlo.";
}

// Lista blanca para lo que pasa por cmd.exe: nada de & | < > ^ % ! " ( ) ni espacios en los argumentos.
const SAFE_ARG = /^[A-Za-z0-9_.;-]+$/;
const SAFE_BAT = /^[\p{L}\p{N} _.\-\\:()]+\.(bat|cmd)$/iu;

/**
 * Windows solo ejecuta un .bat a travÃ©s de cmd.exe. Se arma la orden con cada parte entre comillas
 * y solo si todo cumple la lista blanca, para que no se pueda inyectar ningÃºn comando.
 */
export function toShellCommand(file: string, args: string[]): string {
  if (!SAFE_BAT.test(file)) throw new Error(`Ruta no permitida para ejecutar: ${file}`);
  for (const a of args) if (!SAFE_ARG.test(a)) throw new Error(`Argumento no permitido: ${JSON.stringify(a)}`);
  return [file, ...args].map((x) => `"${x}"`).join(" ");
}

export type ExecPlan = { shell: true; command: string } | { shell: false; file: string; args: string[] };

/** Decide cÃ³mo ejecutar: sin shell siempre, salvo un .bat/.cmd en Windows (con lista blanca). */
export function execPlan(file: string, args: string[], platform: NodeJS.Platform = process.platform): ExecPlan {
  if (platform === "win32" && /\.(bat|cmd)$/i.test(file)) return { shell: true, command: toShellCommand(file, args) };
  return { shell: false, file, args };
}

const SCREENS: Record<DeviceType, { profile: string; width: number; height: number; density: number }> = {
  celular: { profile: "pixel_6", width: 720, height: 1600, density: 320 },
  tablet: { profile: "pixel_tablet", width: 1280, height: 800, density: 160 },
};

export function deviceProfile(t: DeviceType): string {
  return SCREENS[t].profile;
}

/** Ajusta config.ini al diseÃ±o: Play Store, 2 nÃºcleos, 2048 MB y resoluciÃ³n reducida. */
export function patchConfig(text: string, t: DeviceType): string {
  const s = SCREENS[t];
  const want: Record<string, string> = {
    "PlayStore.enabled": "yes",
    "hw.cpu.ncore": String(CORES),
    "hw.ramSize": `${RAM_MB}M`,
    "hw.lcd.width": String(s.width),
    "hw.lcd.height": String(s.height),
    "hw.lcd.density": String(s.density),
    "hw.keyboard": "yes",
  };
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
  const out = lines.map((l) => {
    const k = l.split("=")[0];
    if (k in want) {
      const v = want[k];
      delete want[k];
      return `${k}=${v}`;
    }
    return l;
  });
  for (const [k, v] of Object.entries(want)) out.push(`${k}=${v}`);
  return out.join("\n") + "\n";
}

export async function patchAvdConfig(avdHome: string, avdName: string, t: DeviceType): Promise<void> {
  const f = join(avdHome, `${avdName}.avd`, "config.ini");
  await writeFile(f, patchConfig(await readFile(f, "utf8"), t));
}

/** Ejecuta un programa con argumentos (sin shell; ver execPlan para los .bat de Windows). */
export function makeExec(env: NodeJS.ProcessEnv) {
  return (file: string, args: string[], input?: string): Promise<string> =>
    new Promise((resolve, reject) => {
      const plan = execPlan(file, args);
      const opts = { env, maxBuffer: 16 << 20, timeout: 120_000, windowsHide: true };
      const done = (err: Error | null, stdout: string, stderr: string) => {
        if (err) reject(new Error(`${file.split(/[\\/]/).pop()} ${args.slice(0, 3).join(" ")}: ${(stderr || err.message).trim().split("\n").pop()?.trim()}`));
        else resolve(stdout);
      };
      const child = plan.shell ? execShell(plan.command, opts, done) : execFile(plan.file, plan.args, opts, done);
      if (input !== undefined) child.stdin?.end(input);
    });
}

export function launchEmulator(tools: Tools, avdName: string) {
  const child = spawn(
    tools.emulator,
    ["-avd", avdName, "-no-window", "-no-audio", "-no-boot-anim", "-memory", String(RAM_MB), "-cores", String(CORES)],
    // windowsHide: en Windows, detached abrirÃ­a una ventana de consola por cada emulador.
    { env: tools.env, stdio: "ignore", detached: true, windowsHide: true },
  );
  child.unref();
  return {
    onExit: (cb: (code: number | null) => void) => {
      child.on("exit", cb);
      child.on("error", () => cb(-1));
    },
    kill: () => { child.kill("SIGTERM"); },
  };
}

export async function freeDiskGB(path = homedir()): Promise<number> {
  const s = await statfs(path);
  return (s.bavail * s.bsize) / 1024 ** 3;
}

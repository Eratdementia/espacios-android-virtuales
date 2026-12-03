import { execFile, spawn } from "node:child_process";
import { statfs } from "node:fs/promises";
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { DeviceType } from "../shared/types.ts";

export const SYSTEM_IMAGE = "system-images;android-35;google_apis_playstore;arm64-v8a";
export const RAM_MB = 2048;
export const CORES = 2;

export interface Tools {
  adb: string;
  emulator: string;
  avdmanager: string;
  avdHome: string;
  env: NodeJS.ProcessEnv;
}

/** Rutas reales en esta Mac (ver docs/spike.md). */
export function defaultTools(): Tools {
  const sdk = process.env.ANDROID_HOME || join(homedir(), "Library/Android/sdk");
  return {
    adb: join(sdk, "platform-tools/adb"),
    emulator: join(sdk, "emulator/emulator"),
    // avdmanager de Homebrew: ignora --sdk_root; se le indica el SDK con AVDMANAGER_OPTS.
    avdmanager: process.env.AVDMANAGER || "/opt/homebrew/bin/avdmanager",
    avdHome: join(homedir(), ".android/avd"),
    env: {
      ...process.env,
      ANDROID_HOME: sdk,
      ANDROID_SDK_ROOT: sdk,
      AVDMANAGER_OPTS: `-Dcom.android.sdkmanager.toolsdir=${join(sdk, "cmdline-tools/latest")}`,
    },
  };
}

const SCREENS: Record<DeviceType, { profile: string; width: number; height: number; density: number }> = {
  celular: { profile: "pixel_6", width: 720, height: 1600, density: 320 },
  tablet: { profile: "pixel_tablet", width: 1280, height: 800, density: 160 },
};

export function deviceProfile(t: DeviceType): string {
  return SCREENS[t].profile;
}

/** Ajusta config.ini al diseño: Play Store, 2 núcleos, 2048 MB y resolución reducida. */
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
  const lines = text.split("\n").filter((l) => l.length > 0);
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

/** Ejecuta un programa con argumentos (nunca a través de un shell). */
export function makeExec(env: NodeJS.ProcessEnv) {
  return (file: string, args: string[], input?: string): Promise<string> =>
    new Promise((resolve, reject) => {
      const child = execFile(file, args, { env, maxBuffer: 16 << 20, timeout: 120_000 }, (err, stdout, stderr) => {
        if (err) reject(new Error(`${file.split("/").pop()} ${args.slice(0, 3).join(" ")}: ${(stderr || err.message).trim().split("\n").pop()}`));
        else resolve(stdout);
      });
      if (input !== undefined) child.stdin?.end(input);
    });
}

export function launchEmulator(tools: Tools, avdName: string) {
  const child = spawn(
    tools.emulator,
    ["-avd", avdName, "-no-window", "-no-audio", "-no-boot-anim", "-memory", String(RAM_MB), "-cores", String(CORES)],
    { env: tools.env, stdio: "ignore", detached: true },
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

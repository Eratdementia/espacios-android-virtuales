import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { allowedPortsFor, createApp } from "./http.ts";
import { initialize } from "./boot.ts";
import { defaultTools, freeDiskGB, launchEmulator, makeExec, patchAvdConfig } from "./sdk.ts";
import { createSpaces } from "./spaces.ts";
import { Sessions } from "./stream.ts";
import { SCRCPY_VERSION } from "./scrcpy.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT ?? 8787);
const tools = defaultTools();
const exec = makeExec(tools.env);
const jar = join(root, "vendor", `scrcpy-server-v${SCRCPY_VERSION}`);
if (!existsSync(jar)) {
  console.error(`Falta ${jar}.`);
  process.exit(1);
}

mkdirSync(tools.avdHome, { recursive: true }); // puede ser una carpeta nueva en otro disco
console.log(`Carpeta de los espacios: ${tools.avdHome}`);

const sessions = new Sessions(tools, jar, exec);
let app: ReturnType<typeof createApp> | undefined;

const manager = createSpaces({
  file: join(root, "data", "spaces.json"),
  tools,
  exec,
  launch: (avd) => launchEmulator(tools, avd),
  freeDiskGB: () => freeDiskGB(tools.avdHome), // el disco donde viven los espacios
  patchAvdConfig: (avd, t) => patchAvdConfig(tools.avdHome, avd, t),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  onChange: (spaces) => {
    sessions.sync(spaces);
    app?.broadcast({ type: "spaces", spaces });
  },
});

const dist = join(root, "dist");
app = createApp({
  manager,
  sessionFor: (id) => sessions.waitFor(id),
  staticDir: existsSync(dist) ? dist : undefined,
  allowedPorts: () => allowedPortsFor(PORT, process.env.ESPACIOS_DEV === "1"),
});

await initialize(manager);
sessions.sync(manager.listSpaces());
// Detecta emuladores que se apagan o encienden por fuera.
setInterval(() => manager.refresh().catch(() => {}), 5000);

app.listen(PORT, "127.0.0.1", () => {
  console.log(`Espacios Android: http://127.0.0.1:${PORT}`);
});

const bye = () => {
  sessions.closeAll();
  process.exit(0);
};
process.on("SIGINT", bye);
process.on("SIGTERM", bye);

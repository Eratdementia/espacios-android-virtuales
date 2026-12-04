import { beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSpaces, type Proc, type SpacesDeps } from "../server/spaces.ts";
import { loadSpaces, saveSpaces } from "../server/store.ts";

type Call = { file: string; args: string[] };

/** Emulador falso: adb lo "ve" mientras está vivo. */
class FakeEmu implements Proc {
  alive = true;
  exitCbs: ((code: number | null) => void)[] = [];
  constructor(public avd: string, public serial: string) {}
  onExit(cb: (code: number | null) => void) { this.exitCbs.push(cb); }
  kill() { this.exit(null); }
  exit(code: number | null) { if (!this.alive) return; this.alive = false; this.exitCbs.forEach((c) => c(code)); }
}

function setup(opts: { freeGB?: number; avdmanagerFails?: boolean; booted?: boolean; ignoreKill?: boolean } = {}) {
  const file = join(mkdtempSync(join(tmpdir(), "espacios-")), "spaces.json");
  const calls: Call[] = [];
  const emus: FakeEmu[] = [];
  const avds = new Set<string>(["Medium_Phone_API_37.0"]);
  const state = { freeGB: opts.freeGB ?? 50 };
  let port = 5554;
  const deps: SpacesDeps = {
    file,
    tools: { adb: "adb", emulator: "emulator", avdmanager: "avdmanager", avdHome: "/avd", env: {} },
    async exec(f, args) {
      calls.push({ file: f, args });
      if (f === "avdmanager" && args[0] === "create") {
        if (opts.avdmanagerFails) throw new Error("avdmanager falló");
        const n = args[args.indexOf("-n") + 1];
        await new Promise((r) => setTimeout(r, 5)); // crear tarda: permite que se crucen dos peticiones
        if (avds.has(n)) throw new Error(`AVD ${n} ya existe`);
        avds.add(n);
        return "";
      }
      if (f === "avdmanager" && args[0] === "delete") { avds.delete(args[args.indexOf("-n") + 1]); return ""; }
      if (f === "emulator" && args[0] === "-list-avds") return [...avds].join("\n");
      if (f === "adb" && args[0] === "devices")
        return "List of devices attached\n" + emus.filter((e) => e.alive).map((e) => `${e.serial}\tdevice`).join("\n");
      if (f === "adb" && args[0] === "-s") {
        const emu = emus.find((e) => e.serial === args[1] && e.alive);
        if (!emu) throw new Error("device not found");
        if (args[2] === "emu" && args[3] === "avd" && args[4] === "name") return `${emu.avd}\r\nOK`;
        if (args[2] === "emu" && args[3] === "kill") { if (!opts.ignoreKill) setTimeout(() => emu.exit(0), 1); return "OK"; }
        if (args.includes("sys.boot_completed")) return opts.booted === false ? "" : "1";
      }
      return "";
    },
    launch(avd) {
      calls.push({ file: "launch", args: [avd] });
      const e = new FakeEmu(avd, `emulator-${port}`);
      port += 2;
      emus.push(e);
      return e;
    },
    async freeDiskGB() { return state.freeGB; },
    async patchAvdConfig() {},
    sleep: () => new Promise((r) => setImmediate(r)),
    newId: (() => { let i = 0; return () => `id${++i}`; })(),
    bootTimeoutMs: 50,
    stopTimeoutMs: 30,
  };
  return { deps, calls, emus, avds, file, state };
}

const names = (calls: Call[]) => calls.map((c) => `${c.file} ${c.args.join(" ")}`);

describe("primer arranque", () => {
  it("crea solo 'Espacio 1' tipo celular", async () => {
    const { deps } = setup();
    const sp = createSpaces(deps);
    await sp.ensureFirstSpace();
    await sp.ensureFirstSpace();
    const list = sp.listSpaces();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "Espacio 1", deviceType: "celular", avdName: "espacio_1", status: "apagado" });
  });
  it("si ya existe el registro (aunque esté vacío) no vuelve a crear", async () => {
    const { deps, file } = setup();
    saveSpaces(file, []);
    const sp = createSpaces(deps);
    await sp.ensureFirstSpace();
    expect(sp.listSpaces()).toHaveLength(0);
  });
});

describe("createSpace", () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => { t = setup(); });

  it("rechaza nombre vacío o solo espacios", async () => {
    const sp = createSpaces(t.deps);
    await expect(sp.createSpace("   ", "celular")).rejects.toThrow(/nombre/i);
    expect(sp.listSpaces()).toHaveLength(0);
  });

  it("con menos de 8 GB libres falla y no registra nada ni llama a avdmanager", async () => {
    const s = setup({ freeGB: 7.5 });
    const sp = createSpaces(s.deps);
    await expect(sp.createSpace("Trabajo", "celular")).rejects.toThrow(/disco/i);
    expect(sp.listSpaces()).toHaveLength(0);
    expect(loadSpaces(s.file)).toHaveLength(0);
    expect(names(s.calls).some((c) => c.startsWith("avdmanager create"))).toBe(false);
  });

  it("si avdmanager falla no queda registro", async () => {
    const s = setup({ avdmanagerFails: true });
    const sp = createSpaces(s.deps);
    await expect(sp.createSpace("Trabajo", "celular")).rejects.toThrow();
    expect(sp.listSpaces()).toHaveLength(0);
    expect(loadSpaces(s.file)).toHaveLength(0);
  });

  it("el nombre visible nunca llega a los comandos", async () => {
    const sp = createSpaces(t.deps);
    const s = await sp.createSpace('Niño $(rm -rf ~) & "x"', "tablet");
    expect(s.name).toBe('Niño $(rm -rf ~) & "x"');
    expect(s.avdName).toBe("espacio_1");
    expect(t.calls.flatMap((c) => c.args).some((a) => a.includes("Niño"))).toBe(false);
  });

  it("no reutiliza un nombre de AVD existente aunque no esté en el registro", async () => {
    t.avds.add("espacio_1");
    const sp = createSpaces(t.deps);
    expect((await sp.createSpace("A", "celular")).avdName).toBe("espacio_2");
  });

  it("nombres repetidos se permiten pero cada uno tiene su AVD", async () => {
    const sp = createSpaces(t.deps);
    const a = await sp.createSpace("Correo", "celular");
    const b = await sp.createSpace("Correo", "celular");
    expect(a.avdName).not.toBe(b.avdName);
    expect(a.id).not.toBe(b.id);
  });
});

describe("startSpace / stopSpace", () => {
  it("enciende, encuentra el serial y queda 'encendido'", async () => {
    const t = setup();
    const sp = createSpaces(t.deps);
    const s = await sp.createSpace("A", "celular");
    await sp.startSpace(s.id);
    expect(sp.listSpaces()[0]).toMatchObject({ status: "encendido", serial: "emulator-5554" });
    expect(t.calls.find((c) => c.file === "launch")?.args).toEqual(["espacio_1"]);
  });

  it("apagar deja 'apagado' sin serial", async () => {
    const t = setup();
    const sp = createSpaces(t.deps);
    const s = await sp.createSpace("A", "celular");
    await sp.startSpace(s.id);
    await sp.stopSpace(s.id);
    expect(sp.listSpaces()[0].status).toBe("apagado");
    expect(sp.listSpaces()[0].serial).toBeUndefined();
  });

  it("si no termina de arrancar a tiempo queda en 'error' y se apaga", async () => {
    const t = setup({ booted: false });
    const sp = createSpaces(t.deps);
    const s = await sp.createSpace("A", "celular");
    await expect(sp.startSpace(s.id)).rejects.toThrow();
    expect(sp.listSpaces()[0].status).toBe("error");
    expect(t.emus[0].alive).toBe(false);
  });

  it("salida inesperada del proceso deja 'error' o 'apagado' y los demás siguen", async () => {
    const t = setup();
    const sp = createSpaces(t.deps);
    const a = await sp.createSpace("A", "celular");
    const b = await sp.createSpace("B", "celular");
    await sp.startSpace(a.id);
    await sp.startSpace(b.id);
    t.emus[0].exit(1);
    const [sa, sb] = sp.listSpaces();
    expect(["error", "apagado"]).toContain(sa.status);
    expect(sa.serial).toBeUndefined();
    expect(sb.status).toBe("encendido");
  });

  it("avisa al encender un quinto espacio", async () => {
    const t = setup();
    const sp = createSpaces(t.deps);
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push((await sp.createSpace(`E${i}`, "celular")).id);
    for (let i = 0; i < 4; i++) expect((await sp.startSpace(ids[i])).warning).toBeUndefined();
    expect((await sp.startSpace(ids[4])).warning).toMatch(/memoria/i);
  });
});

describe("deleteSpace", () => {
  it("borrar uno encendido llama a apagar antes que borrar", async () => {
    const t = setup();
    const sp = createSpaces(t.deps);
    const s = await sp.createSpace("A", "celular");
    await sp.startSpace(s.id);
    await sp.deleteSpace(s.id);
    const n = names(t.calls);
    const kill = n.findIndex((c) => c.includes("emu kill"));
    const del = n.findIndex((c) => c.startsWith("avdmanager delete avd"));
    expect(kill).toBeGreaterThanOrEqual(0);
    expect(del).toBeGreaterThan(kill);
    expect(sp.listSpaces()).toHaveLength(0);
    expect(loadSpaces(t.file)).toHaveLength(0);
  });

  it("borrar solo afecta a ese espacio", async () => {
    const t = setup();
    const sp = createSpaces(t.deps);
    const a = await sp.createSpace("A", "celular");
    await sp.createSpace("B", "celular");
    await sp.deleteSpace(a.id);
    expect(sp.listSpaces().map((s) => s.name)).toEqual(["B"]);
    expect(t.avds.has("Medium_Phone_API_37.0")).toBe(true);
  });

  it("borrar un AVD sin prefijo lanza error", async () => {
    const t = setup();
    saveSpaces(t.file, []);
    // Registro manipulado a mano con un AVD ajeno: loadSpaces ya lo filtra,
    // y deleteAvd lo rechaza aunque se llame directo.
    const sp = createSpaces(t.deps);
    await expect(sp.deleteAvd("Medium_Phone_API_37.0")).rejects.toThrow(/propio/i);
    expect(names(t.calls).some((c) => c.startsWith("avdmanager delete"))).toBe(false);
  });
});

describe("reinicio del servidor", () => {
  it("un emulador activo se reconoce por su nombre AVD y no se duplica", async () => {
    const t = setup();
    const sp1 = createSpaces(t.deps);
    const s = await sp1.createSpace("A", "celular");
    await sp1.startSpace(s.id);
    const launches = t.calls.filter((c) => c.file === "launch").length;

    const sp2 = createSpaces(t.deps); // servidor nuevo, mismo registro
    await sp2.refresh();
    expect(sp2.listSpaces()[0]).toMatchObject({ status: "encendido", serial: "emulator-5554" });
    await sp2.startSpace(s.id); // ya encendido: no lanza otro
    expect(t.calls.filter((c) => c.file === "launch").length).toBe(launches);
  });

  it("refresh marca 'apagado' a uno que ya no aparece en adb", async () => {
    const t = setup();
    const sp1 = createSpaces(t.deps);
    const s = await sp1.createSpace("A", "celular");
    await sp1.startSpace(s.id);
    const sp2 = createSpaces(t.deps);
    await sp2.refresh();
    t.emus[0].alive = false; // murió sin que este servidor fuera su padre
    await sp2.refresh();
    expect(sp2.listSpaces()[0].status).toBe("encendido"); // un fallo no basta
    await sp2.refresh();
    expect(sp2.listSpaces()[0].status).toBe("apagado");
  });

  it("un fallo puntual de 'emu avd name' no lo marca apagado ni cambia su serial", async () => {
    const t = setup();
    const sp = createSpaces(t.deps);
    const s = await sp.createSpace("A", "celular");
    await sp.startSpace(s.id);
    const exec = t.deps.exec;
    let fails = 0;
    t.deps.exec = async (f, args, input) => {
      if (args.includes("avd") && args.includes("name") && fails-- > 0) throw new Error("timeout");
      return exec(f, args, input);
    };
    const seen: string[] = [];
    const sp2 = createSpaces({ ...t.deps, onChange: (x) => seen.push(x[0].status) });
    await sp2.refresh(); // reconoce
    fails = 1;
    await sp2.refresh(); // falla una vez
    await sp2.refresh(); // vuelve a verlo
    expect(sp2.listSpaces()[0]).toMatchObject({ status: "encendido", serial: "emulator-5554" });
    expect(seen).not.toContain("apagado");
  });
});

describe("arreglos de la revisión", () => {
  it("borrar tras reiniciar el servidor con un emulador que no se apaga: no borra el AVD", async () => {
    const t = setup({ ignoreKill: true });
    const sp1 = createSpaces(t.deps);
    const s = await sp1.createSpace("A", "celular");
    await sp1.startSpace(s.id);
    const sp2 = createSpaces(t.deps); // servidor reiniciado: no es padre del emulador
    await sp2.refresh();
    await expect(sp2.deleteSpace(s.id)).rejects.toThrow(/apagar/i);
    expect(names(t.calls).some((c) => c.startsWith("avdmanager delete"))).toBe(false);
    expect(sp2.listSpaces()).toHaveLength(1);
    expect(sp2.listSpaces()[0].status).toBe("encendido");
  });

  it("dos creaciones a la vez dan AVD distintos y ninguna borra la otra", async () => {
    const t = setup();
    const sp = createSpaces(t.deps);
    const [a, b] = await Promise.all([sp.createSpace("A", "celular"), sp.createSpace("B", "celular")]);
    expect(a.avdName).not.toBe(b.avdName);
    expect(t.avds.has(a.avdName) && t.avds.has(b.avdName)).toBe(true);
    expect(names(t.calls).some((c) => c.startsWith("avdmanager delete"))).toBe(false);
  });

  it("si avdmanager create falla porque el AVD ya existe, no se borra ese AVD ajeno a esta petición", async () => {
    const t = setup();
    const sp = createSpaces(t.deps);
    // Otro proceso crea espacio_1 justo después de que se lea la lista.
    const realExec = t.deps.exec;
    t.deps.exec = async (f, args, input) => {
      if (f === "avdmanager" && args[0] === "create") t.avds.add("espacio_1");
      return realExec(f, args, input);
    };
    await expect(sp.createSpace("A", "celular")).rejects.toThrow();
    expect(names(t.calls).some((c) => c.startsWith("avdmanager delete"))).toBe(false);
  });

  it("dos 'encender' seguidos lanzan un solo emulador", async () => {
    const t = setup();
    const sp = createSpaces(t.deps);
    const s = await sp.createSpace("A", "celular");
    const r = await Promise.allSettled([sp.startSpace(s.id), sp.startSpace(s.id)]);
    expect(t.calls.filter((c) => c.file === "launch")).toHaveLength(1);
    expect(r.some((x) => x.status === "fulfilled")).toBe(true);
    expect(sp.listSpaces()[0].status).toBe("encendido");
  });

  it("el aviso de memoria aparece en el espacio antes de que termine de arrancar", async () => {
    const t = setup();
    const changes: string[] = [];
    t.deps.onChange = (list) => { const x = list.find((y) => y.name === "E4"); if (x?.status === "encendiendo" && x.warning) changes.push(x.warning); };
    const sp = createSpaces(t.deps);
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push((await sp.createSpace(`E${i}`, "celular")).id);
    for (let i = 0; i < 5; i++) await sp.startSpace(ids[i]);
    expect(changes[0]).toMatch(/memoria/i);
  });

  it("encender con poco disco avisa, y con casi nada se niega sin lanzar el emulador", async () => {
    const t = setup();
    const sp = createSpaces(t.deps);
    const s = await sp.createSpace("A", "celular");
    t.state.freeGB = 5;
    expect((await sp.startSpace(s.id)).warning).toMatch(/disco/i);
    await sp.stopSpace(s.id);
    t.state.freeGB = 2;
    const launches = t.calls.filter((c) => c.file === "launch").length;
    await expect(sp.startSpace(s.id)).rejects.toThrow(/disco/i);
    expect(t.calls.filter((c) => c.file === "launch").length).toBe(launches);
  });
});

describe("updateSpace", () => {
  it("cambia nombre, color y ancho sin ejecutar comandos", async () => {
    const t = setup();
    const sp = createSpaces(t.deps);
    const s = await sp.createSpace("A", "celular");
    const n = t.calls.length;
    const u = await sp.updateSpace(s.id, { name: 'Niño & "x" $(rm)', color: "rojo", width: 400 });
    expect(u).toMatchObject({ name: 'Niño & "x" $(rm)', color: "rojo", width: 400 });
    expect(t.calls.length).toBe(n);
    expect(loadSpaces(t.file)[0]).toMatchObject({ name: 'Niño & "x" $(rm)', color: "rojo", width: 400 });
  });

  it("rechaza nombre vacío y color desconocido sin cambiar el registro", async () => {
    const t = setup();
    const sp = createSpaces(t.deps);
    const s = await sp.createSpace("A", "celular");
    await expect(sp.updateSpace(s.id, { name: "  " })).rejects.toThrow(/nombre/i);
    await expect(sp.updateSpace(s.id, { color: "negro" as never })).rejects.toThrow(/color/i);
    expect(loadSpaces(t.file)[0]).toMatchObject({ name: "A" });
    expect(loadSpaces(t.file)[0].color).toBeUndefined();
  });

  it("limita el ancho y rechaza valores no numéricos", async () => {
    const t = setup();
    const sp = createSpaces(t.deps);
    const s = await sp.createSpace("A", "celular");
    expect((await sp.updateSpace(s.id, { width: 9999 })).width).toBe(900);
    expect((await sp.updateSpace(s.id, { width: -5 })).width).toBe(200);
    await expect(sp.updateSpace(s.id, { width: NaN })).rejects.toThrow(/ancho/i);
  });

  it("editar un espacio encendido no cambia status ni serial", async () => {
    const t = setup();
    const sp = createSpaces(t.deps);
    const s = await sp.createSpace("A", "celular");
    await sp.startSpace(s.id);
    await sp.updateSpace(s.id, { name: "B" });
    expect(sp.listSpaces()[0]).toMatchObject({ name: "B", status: "encendido", serial: "emulator-5554" });
  });
});

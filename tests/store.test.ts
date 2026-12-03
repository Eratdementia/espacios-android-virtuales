import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isOwnAvd, loadSpaces, newAvdName, saveSpaces } from "../server/store.ts";
import type { Space } from "../shared/types.ts";

const tmp = () => join(mkdtempSync(join(tmpdir(), "espacios-")), "spaces.json");

describe("isOwnAvd", () => {
  it("rechaza Medium_Phone", () => expect(isOwnAvd("Medium_Phone")).toBe(false));
  it("acepta espacio_1", () => expect(isOwnAvd("espacio_1")).toBe(true));
  it("rechaza nombres con prefijo pero caracteres raros", () => {
    expect(isOwnAvd("espacio_1; rm -rf /")).toBe(false);
    expect(isOwnAvd("espacio_")).toBe(false);
    expect(isOwnAvd("Medium_Phone_espacio_1")).toBe(false);
  });
});

describe("newAvdName", () => {
  it("da el siguiente número", () => expect(newAvdName(["espacio_1"])).toBe("espacio_2"));
  it("empieza en 1 sin existentes", () => expect(newAvdName([])).toBe("espacio_1"));
  it("ignora AVD ajenos y usa el mayor + 1", () =>
    expect(newAvdName(["Medium_Phone", "espacio_3", "espacio_1"])).toBe("espacio_4"));
});

describe("loadSpaces / saveSpaces", () => {
  it("archivo inexistente devuelve []", () => expect(loadSpaces(tmp())).toEqual([]));
  it("guardar y leer conserva el nombre con acentos y símbolos", () => {
    const f = tmp();
    const s: Space = { id: "a1", name: 'Niño & "test"', deviceType: "celular", avdName: "espacio_1", status: "apagado" };
    saveSpaces(f, [s]);
    expect(loadSpaces(f)[0].name).toBe('Niño & "test"');
  });
  it("al leer, todos quedan apagados y sin serial (el estado real se detecta después)", () => {
    const f = tmp();
    saveSpaces(f, [{ id: "a1", name: "X", deviceType: "tablet", avdName: "espacio_1", status: "encendido", serial: "emulator-5554" }]);
    expect(loadSpaces(f)[0]).toEqual({ id: "a1", name: "X", deviceType: "tablet", avdName: "espacio_1", status: "apagado" });
  });
  it("guardar y leer conserva color y ancho", () => {
    const f = tmp();
    saveSpaces(f, [{ id: "a1", name: "X", deviceType: "celular", avdName: "espacio_1", status: "apagado", color: "azul", width: 350 }]);
    expect(loadSpaces(f)[0]).toMatchObject({ color: "azul", width: 350 });
  });
  it("registro antiguo sin color ni ancho carga", () => {
    const f = tmp();
    saveSpaces(f, [{ id: "a1", name: "X", deviceType: "celular", avdName: "espacio_1", status: "apagado" }]);
    const s = loadSpaces(f)[0];
    expect(s.color).toBeUndefined();
    expect(s.width).toBeUndefined();
  });
});

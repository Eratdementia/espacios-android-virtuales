import { describe, expect, it } from "vitest";
import { dispatch, targets, type Controller } from "../server/dispatch.ts";
import type { Action, Space } from "../shared/types.ts";

const sp = (id: string, status: Space["status"]): Space => ({
  id, name: id, deviceType: "celular", avdName: `espacio_${id}`, status, serial: status === "encendido" ? `emulator-${id}` : undefined,
});
const spaces = [sp("1", "encendido"), sp("2", "apagado"), sp("3", "encendido"), sp("4", "encendiendo")];

describe("targets", () => {
  it("todos devuelve solo los encendidos", () =>
    expect(targets(spaces, "todos", "2").map((s) => s.id)).toEqual(["1", "3"]));
  it("solo-uno devuelve el seleccionado si está encendido", () =>
    expect(targets(spaces, "solo-uno", "3").map((s) => s.id)).toEqual(["3"]));
  it("solo-uno con el seleccionado apagado devuelve []", () => expect(targets(spaces, "solo-uno", "2")).toEqual([]));
  it("solo-uno sin selección devuelve []", () => expect(targets(spaces, "solo-uno", undefined)).toEqual([]));
  it("solo-uno con id desconocido devuelve []", () => expect(targets(spaces, "solo-uno", "zz")).toEqual([]));
});

describe("dispatch", () => {
  const recorder = (failOn?: string) => {
    const got: { id: string; action: Action }[] = [];
    const controllerFor = (s: Space): Controller => ({
      async send(action) {
        if (s.id === failOn) throw new Error("se cayó");
        got.push({ id: s.id, action });
      },
    });
    return { got, controllerFor };
  };
  const touch: Action = { kind: "touch", phase: "down", x: 0.5, y: 0.5 };

  it("envía la acción a cada destino", async () => {
    const r = recorder();
    const res = await dispatch(touch, "todos", undefined, { spaces: () => spaces, controllerFor: r.controllerFor });
    expect(r.got.map((g) => g.id)).toEqual(["1", "3"]);
    expect(res.every((x) => x.ok)).toBe(true);
  });

  it("un destino que falla no impide los demás", async () => {
    const r = recorder("1");
    const res = await dispatch(touch, "todos", undefined, { spaces: () => spaces, controllerFor: r.controllerFor });
    expect(r.got.map((g) => g.id)).toEqual(["3"]);
    expect(res.find((x) => x.id === "1")).toMatchObject({ ok: false, error: "se cayó" });
    expect(res.find((x) => x.id === "3")).toMatchObject({ ok: true });
  });

  it("rechaza acciones mal formadas sin enviar nada", async () => {
    const r = recorder();
    const bad = [
      { kind: "touch", phase: "down", x: 2, y: 0.5 },
      { kind: "touch", phase: "zz", x: 0.1, y: 0.1 },
      { kind: "key", key: "power" },
      { kind: "text", text: 5 },
      { kind: "otra" },
    ];
    for (const a of bad)
      await expect(dispatch(a as unknown as Action, "todos", undefined, { spaces: () => spaces, controllerFor: r.controllerFor })).rejects.toThrow();
    expect(r.got).toEqual([]);
  });
});

import { validateAction as validateVolume } from "../server/dispatch.ts";
describe("teclas de volumen", () => {
  it("se aceptan volume_up y volume_down", () => {
    expect(validateVolume({ kind: "key", key: "volume_up" })).toEqual({ kind: "key", key: "volume_up" });
    expect(validateVolume({ kind: "key", key: "volume_down" })).toEqual({ kind: "key", key: "volume_down" });
  });
});

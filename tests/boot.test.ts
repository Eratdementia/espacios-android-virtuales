import { describe, expect, it } from "vitest";
import { initialize } from "../server/boot.ts";

describe("initialize", () => {
  it("si crear el primer espacio falla, se registra el error y el arranque sigue", async () => {
    const logs: string[] = [];
    let refreshed = false;
    await initialize(
      {
        ensureFirstSpace: async () => { throw new Error("Espacio en disco insuficiente"); },
        refresh: async () => { refreshed = true; },
      },
      (m) => logs.push(m),
    );
    expect(logs.join(" ")).toMatch(/disco insuficiente/);
    expect(refreshed).toBe(true);
  });
  it("si refresh falla (adb no responde), tampoco se detiene", async () => {
    const logs: string[] = [];
    await initialize({ ensureFirstSpace: async () => {}, refresh: async () => { throw new Error("adb"); } }, (m) => logs.push(m));
    expect(logs.join(" ")).toMatch(/adb/);
  });
});

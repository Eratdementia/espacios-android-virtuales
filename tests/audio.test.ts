import { describe, expect, it } from "vitest";
import { s16leToPlanar } from "../src/audio.ts";

describe("s16leToPlanar", () => {
  it("separa los canales intercalados y escala a [-1, 1)", () => {
    // 2 fotogramas estéreo: (L=32767, R=-32768), (L=0, R=16384)
    const b = new Uint8Array(8);
    const v = new DataView(b.buffer);
    v.setInt16(0, 32767, true);
    v.setInt16(2, -32768, true);
    v.setInt16(4, 0, true);
    v.setInt16(6, 16384, true);
    const [l, r] = s16leToPlanar(b, 2);
    expect(Array.from(l)).toEqual([32767 / 32768, 0]);
    expect(Array.from(r)).toEqual([-1, 0.5]);
  });

  it("ignora un byte suelto al final y funciona con un subarray desalineado", () => {
    const big = new Uint8Array(1 + 4 + 1);
    new DataView(big.buffer).setInt16(1, 8192, true);
    const [l, r] = s16leToPlanar(big.subarray(1), 2);
    expect(Array.from(l)).toEqual([0.25]);
    expect(Array.from(r)).toEqual([0]);
  });
});

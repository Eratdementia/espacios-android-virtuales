import { describe, expect, it } from "vitest";
import { ScrcpySession } from "../server/stream.ts";

/** Sesión sin dispositivo: se le conecta un "socket de control" falso que anota lo escrito. */
function sessionWithFakeControl() {
  const s = new ScrcpySession("emulator-1", { adb: "adb", emulator: "", avdmanager: "", avdHome: "", env: {} }, "", async () => "");
  const written: number[][] = [];
  (s as unknown as { control: unknown }).control = {
    write: (b: Uint8Array, cb: (e?: Error) => void) => { written.push([...b]); cb(); return true; },
    destroy() {},
  };
  const feed = (b: Buffer) => (s as unknown as { onVideo(b: Buffer): void }).onVideo(b);
  const feedAudio = (b: Buffer) => (s as unknown as { onAudio(b: Buffer): void }).onAudio(b);
  return { s, written, feed, feedAudio };
}

const head = () => {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(0x68323634, 1);
  b.writeUInt32BE(720, 5);
  b.writeUInt32BE(1600, 9);
  return b;
};
const packet = (config: boolean, key: boolean) => {
  const b = Buffer.alloc(14);
  let p = 1n;
  if (config) p |= 1n << 63n;
  if (key) p |= 1n << 62n;
  b.writeBigUInt64BE(p, 0);
  b.writeUInt32BE(2, 8);
  return b;
};

describe("ScrcpySession.subscribe", () => {
  it("no pide reiniciar el video antes del primer fotograma (scrcpy 3.3.3 se cae)", () => {
    const { s, written } = sessionWithFakeControl();
    s.subscribe(() => {});
    expect(written).toEqual([]);
  });

  it("con video ya en marcha, un visor nuevo pide un fotograma completo", () => {
    const { s, written, feed } = sessionWithFakeControl();
    feed(Buffer.concat([head(), packet(true, false), packet(false, true)]));
    s.subscribe(() => {});
    expect(written).toEqual([[17]]);
  });

  it("al cerrar, avisa a los visores con 'end'", () => {
    const { s } = sessionWithFakeControl();
    const got: string[] = [];
    s.subscribe((p) => got.push(p.type));
    s.close();
    expect(got).toContain("end");
  });
});

import { vi } from "vitest";
import { Sessions } from "../server/stream.ts";

describe("Sessions: reapertura", () => {
  /** Sesiones falsas que arrancan al instante; el test decide cuándo se cortan. */
  function fakeFactory() {
    const made: { close(reason?: string): void }[] = [];
    const make = () => {
      const s = {
        isClosed: false,
        closeReason: "",
        onClose: undefined as undefined | (() => void),
        async start() {},
        close(reason = "corte") { if (s.isClosed) return; s.isClosed = true; s.closeReason = reason; s.onClose?.(); },
        subscribe: () => () => {},
        send: async () => {},
      };
      made.push(s);
      return s;
    };
    return { made, make };
  }

  it("reabre tras cortes aislados aunque pasen muchos (la cuenta vuelve a cero si duró)", async () => {
    vi.useFakeTimers();
    const f = fakeFactory();
    const ss = new Sessions({ adb: "", emulator: "", avdmanager: "", avdHome: "", env: {} }, "", async () => "", () => {}, f.make as never);
    ss.sync([{ id: "a", status: "encendido", serial: "emulator-1" }]);
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(60_000); // estuvo bien un minuto
      f.made.at(-1)!.close();
      await vi.advanceTimersByTimeAsync(3_000);
    }
    expect(f.made).toHaveLength(7);
    expect(ss.get("a")).toBeDefined();
    vi.useRealTimers();
  });

  it("deja de reintentar tras 3 cortes seguidos y rápidos", async () => {
    vi.useFakeTimers();
    const f = fakeFactory();
    const ss = new Sessions({ adb: "", emulator: "", avdmanager: "", avdHome: "", env: {} }, "", async () => "", () => {}, f.make as never);
    ss.sync([{ id: "a", status: "encendido", serial: "emulator-1" }]);
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(10);
      f.made.at(-1)!.close();
      await vi.advanceTimersByTimeAsync(3_000);
    }
    expect(f.made).toHaveLength(3);
    vi.useRealTimers();
  });
});

describe("ScrcpySession.subscribeAudio", () => {
  const aframe = (ptsFlags: bigint, n: number) => {
    const b = Buffer.alloc(12 + n);
    b.writeBigUInt64BE(ptsFlags, 0);
    b.writeUInt32BE(n, 8);
    return b;
  };
  const raw = Buffer.from([0x00, 0x72, 0x61, 0x77]);

  it("PCM: manda info (raw) al llegar tarde y deja de mandar al desuscribirse", () => {
    const { s, feedAudio } = sessionWithFakeControl();
    feedAudio(Buffer.concat([raw, aframe(1n, 8)]));
    const got: unknown[] = [];
    const off = s.subscribeAudio((e) => got.push(e.type === "info" ? e : e.type));
    expect(got).toEqual([{ type: "info", codec: "raw" }]);
    feedAudio(aframe(2n, 8));
    expect(got).toEqual([{ type: "info", codec: "raw" }, "data"]);
    off();
    feedAudio(aframe(3n, 8));
    expect(got).toHaveLength(2);
  });

  it("audio no disponible no cierra la sesión", () => {
    const { s, feed, feedAudio } = sessionWithFakeControl();
    const audio: string[] = [];
    const video: string[] = [];
    s.subscribeAudio((e) => audio.push(e.type));
    s.subscribe((p) => video.push(p.type));
    feedAudio(Buffer.from([0, 0, 0, 0]));
    expect(audio).toEqual(["unavailable"]);
    feed(Buffer.concat([head(), packet(true, false), packet(false, true)]));
    expect(s.isClosed).toBe(false);
    expect(video).toContain("data");
    const late: string[] = [];
    s.subscribeAudio((e) => late.push(e.type));
    expect(late).toEqual(["unavailable"]);
  });

  it("al cerrar, avisa a los oyentes de audio con 'end'", () => {
    const { s } = sessionWithFakeControl();
    const got: string[] = [];
    s.subscribeAudio((e) => got.push(e.type));
    s.close();
    expect(got).toContain("end");
  });
});

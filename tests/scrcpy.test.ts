import { describe, expect, it } from "vitest";
import { encodeKey, encodeResetVideo, encodeSetClipboard, encodeText, encodeTouch, FrameParser, KEYCODES, serverArgs, splitText, AudioParser } from "../server/scrcpy.ts";

const hex = (u: Uint8Array) => Buffer.from(u).toString("hex");

describe("mensajes de control (scrcpy 3.3.3, big endian)", () => {
  it("toque: 32 bytes con posición en píxeles del video", () => {
    const m = encodeTouch("down", 0.5, 0.25, 720, 1600);
    expect(m.length).toBe(32);
    const v = new DataView(m.buffer, m.byteOffset);
    expect(v.getUint8(0)).toBe(2); // InjectTouch
    expect(v.getUint8(1)).toBe(0); // ACTION_DOWN
    expect(v.getBigInt64(2)).toBe(-2n); // dedo genérico
    expect(v.getUint32(10)).toBe(360);
    expect(v.getUint32(14)).toBe(400);
    expect(v.getUint16(18)).toBe(720);
    expect(v.getUint16(20)).toBe(1600);
    expect(v.getUint16(22)).toBe(0xffff); // presión 1
  });
  it("toque: up tiene presión 0 y acción 1; move acción 2; coordenadas se limitan al borde", () => {
    const up = new DataView(encodeTouch("up", 1, 1, 720, 1600).buffer);
    expect(up.getUint8(1)).toBe(1);
    expect(up.getUint16(22)).toBe(0);
    expect(up.getUint32(10)).toBe(719);
    expect(up.getUint32(14)).toBe(1599);
    expect(new DataView(encodeTouch("move", 0, 0, 720, 1600).buffer).getUint8(1)).toBe(2);
  });
  it("texto: tipo 1 + longitud u32 + UTF-8", () => {
    expect(hex(encodeText("ñ"))).toBe("01" + "00000002" + "c3b1");
  });
  it("tecla: down y up con keycode", () => {
    const [d, u] = encodeKey(KEYCODES.home);
    expect(hex(d)).toBe("00" + "00" + "00000003" + "00000000" + "00000000");
    expect(hex(u)).toBe("00" + "01" + "00000003" + "00000000" + "00000000");
    expect(KEYCODES).toMatchObject({ back: 4, home: 3, recents: 187, enter: 66, delete: 67 });
  });
  it("portapapeles con pegar", () => {
    expect(hex(encodeSetClipboard("é", 7n))).toBe("09" + "0000000000000007" + "01" + "00000002" + "c3a9");
  });
  it("reiniciar video: un byte 17", () => expect(hex(encodeResetVideo())).toBe("11"));
  it("splitText no parte caracteres y respeta 300 bytes", () => {
    const parts = splitText("ñ".repeat(200));
    expect(parts.every((p) => Buffer.byteLength(p) <= 300)).toBe(true);
    expect(parts.join("")).toBe("ñ".repeat(200));
  });
});

describe("serverArgs", () => {
  it("versión, scid en hex de 8, con audio, túnel directo", () => {
    const a = serverArgs(0x1a2b);
    expect(a[0]).toBe("3.3.3");
    expect(a).toContain("scid=00001a2b");
    expect(a).toContain("audio=true");
    expect(a).toContain("tunnel_forward=true");
    expect(a).toContain("send_device_meta=false");
  });
});

describe("FrameParser", () => {
  const frame = (config: boolean, key: boolean, pts: bigint, data: number[]) => {
    const b = Buffer.alloc(12 + data.length);
    let p = pts;
    if (config) p |= 1n << 63n;
    if (key) p |= 1n << 62n;
    b.writeBigUInt64BE(p, 0);
    b.writeUInt32BE(data.length, 8);
    Buffer.from(data).copy(b, 12);
    return b;
  };

  it("lee el byte inicial, el codec y los paquetes aunque lleguen troceados", () => {
    const head = Buffer.alloc(13);
    head.writeUInt8(0, 0); // dummy byte
    head.writeUInt32BE(0x68323634, 1); // "h264"
    head.writeUInt32BE(720, 5);
    head.writeUInt32BE(1600, 9);
    const all = Buffer.concat([head, frame(true, false, 0n, [1, 2, 3]), frame(false, true, 99n, [4, 5])]);
    const p = new FrameParser();
    const out = [];
    for (let i = 0; i < all.length; i += 5) out.push(...p.push(all.subarray(i, i + 5)));
    expect(p.codec).toEqual({ codec: "h264", width: 720, height: 1600 });
    expect(out).toEqual([
      { type: "config", data: new Uint8Array([1, 2, 3]) },
      { type: "data", keyframe: true, pts: 99n, data: new Uint8Array([4, 5]) },
    ]);
  });
});

describe("audio", () => {
  const frame = (ptsFlags: bigint, data: Buffer) => {
    const h = Buffer.alloc(12);
    h.writeBigUInt64BE(ptsFlags, 0);
    h.writeUInt32BE(data.length, 8);
    return Buffer.concat([h, data]);
  };

  it("AudioParser lee códec, config y datos aunque lleguen troceados", () => {
    const cfg = Buffer.from("OpusHead...........").subarray(0, 19);
    const data = Buffer.from([1, 2, 3, 4, 5]);
    const all = Buffer.concat([Buffer.from([0x6f, 0x70, 0x75, 0x73]), frame(1n << 63n, cfg), frame(960n, data)]);
    const p = new AudioParser();
    const out = [];
    for (const b of all) out.push(...p.push(Uint8Array.of(b)));
    expect(p.codec).toBe("opus");
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({ type: "config", data: new Uint8Array(cfg) });
    expect(out[1]).toEqual({ type: "data", pts: 960n, data: new Uint8Array(data) });
  });

  it("AudioParser: id 0 es disabled y 1 es error", () => {
    const a = new AudioParser();
    expect(a.push(Uint8Array.of(0, 0, 0, 0, 9, 9, 9))).toEqual([]);
    expect(a.codec).toBe("disabled");
    const b = new AudioParser();
    expect(b.push(Uint8Array.of(0, 0, 0, 1))).toEqual([]);
    expect(b.codec).toBe("error");
  });

  it("AudioParser reconoce el id de PCM (\\0raw) como 'raw'", () => {
    const p = new AudioParser();
    p.push(Uint8Array.of(0x00, 0x72, 0x61, 0x77));
    expect(p.codec).toBe("raw");
  });

  it("serverArgs pide audio PCM de la salida", () => {
    const a = serverArgs(1);
    expect(a).toContain("audio=true");
    expect(a).toContain("audio_codec=raw");
    expect(a).toContain("audio_source=output");
    expect(a).not.toContain("audio=false");
  });
});

describe("teclas de volumen", () => {
  it("volume_up es 24 y volume_down es 25", () => {
    expect(KEYCODES).toMatchObject({ volume_up: 24, volume_down: 25 });
  });
});

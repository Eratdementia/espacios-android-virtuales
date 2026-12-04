// Protocolo de scrcpy-server 3.3.3 (formato verificado contra @yume-chan/scrcpy 2.3.0).
export const SCRCPY_VERSION = "3.3.3";

export const KEYCODES = { back: 4, home: 3, recents: 187, enter: 66, delete: 67, volume_up: 24, volume_down: 25 } as const;

const TYPE = { key: 0, text: 1, touch: 2, setClipboard: 9, resetVideo: 17 } as const;
const MOTION = { down: 0, up: 1, move: 2 } as const;
const POINTER_GENERIC_FINGER = -2n;
const TEXT_MAX_BYTES = 300;

export function serverArgs(scid: number, maxSize = 1600): string[] {
  return [
    SCRCPY_VERSION,
    `scid=${scid.toString(16).padStart(8, "0")}`,
    "log_level=info",
    "tunnel_forward=true",
    "audio=true",
    "audio_codec=raw", // PCM s16le 48 kHz estéreo: el navegador no necesita decodificador (Brave no trae AudioDecoder)
    "audio_source=output", // toda la salida de Android (verificado en el emulador con -no-audio)
    "control=true",
    "video_codec=h264",
    `max_size=${maxSize}`,
    "max_fps=30",
    "video_bit_rate=4000000",
    "send_device_meta=false",
    "send_dummy_byte=true",
    "send_codec_meta=true",
    "send_frame_meta=true",
    "clipboard_autosync=false",
    "power_off_on_close=false",
    "cleanup=true",
  ];
}

export function encodeTouch(phase: "down" | "move" | "up", x: number, y: number, w: number, h: number): Uint8Array {
  const b = new Uint8Array(32);
  const v = new DataView(b.buffer);
  const px = Math.min(w - 1, Math.max(0, Math.round(x * w)));
  const py = Math.min(h - 1, Math.max(0, Math.round(y * h)));
  v.setUint8(0, TYPE.touch);
  v.setUint8(1, MOTION[phase]);
  v.setBigInt64(2, POINTER_GENERIC_FINGER);
  v.setUint32(10, px);
  v.setUint32(14, py);
  v.setUint16(18, w);
  v.setUint16(20, h);
  v.setUint16(22, phase === "up" ? 0 : 0xffff);
  v.setUint32(24, 0); // actionButton
  v.setUint32(28, 0); // buttons
  return b;
}

function withString(head: Uint8Array, text: string): Uint8Array {
  const t = new TextEncoder().encode(text);
  const b = new Uint8Array(head.length + 4 + t.length);
  b.set(head, 0);
  new DataView(b.buffer).setUint32(head.length, t.length);
  b.set(t, head.length + 4);
  return b;
}

export function encodeText(text: string): Uint8Array {
  return withString(new Uint8Array([TYPE.text]), text);
}

/** Pulsación completa: [bajar, subir]. */
export function encodeKey(keycode: number): [Uint8Array, Uint8Array] {
  const one = (action: number) => {
    const b = new Uint8Array(14);
    const v = new DataView(b.buffer);
    v.setUint8(0, TYPE.key);
    v.setUint8(1, action);
    v.setUint32(2, keycode);
    return b;
  };
  return [one(0), one(1)];
}

export function encodeSetClipboard(text: string, sequence: bigint): Uint8Array {
  const head = new Uint8Array(10);
  const v = new DataView(head.buffer);
  v.setUint8(0, TYPE.setClipboard);
  v.setBigUint64(1, sequence);
  v.setUint8(9, 1); // pegar
  return withString(head, text);
}

export function encodeResetVideo(): Uint8Array {
  return new Uint8Array([TYPE.resetVideo]);
}

/** Divide en trozos de hasta 300 bytes UTF-8 sin partir caracteres. */
export function splitText(text: string): string[] {
  const parts: string[] = [];
  let cur = "";
  for (const ch of text) {
    if (Buffer.byteLength(cur + ch) > TEXT_MAX_BYTES) {
      parts.push(cur);
      cur = "";
    }
    cur += ch;
  }
  if (cur) parts.push(cur);
  return parts;
}

export type VideoPacket =
  | { type: "config"; data: Uint8Array }
  | { type: "data"; keyframe: boolean; pts: bigint; data: Uint8Array };

/** Lee el socket de video: byte inicial, metadatos del codec (12 bytes) y paquetes con cabecera de 12 bytes. */
export class FrameParser {
  private buf = Buffer.alloc(0);
  private stage: "dummy" | "codec" | "frames" = "dummy";
  codec?: { codec: string; width: number; height: number };

  push(chunk: Uint8Array): VideoPacket[] {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : Buffer.from(chunk);
    const out: VideoPacket[] = [];
    for (;;) {
      if (this.stage === "dummy") {
        if (this.buf.length < 1) break;
        this.buf = this.buf.subarray(1);
        this.stage = "codec";
      } else if (this.stage === "codec") {
        if (this.buf.length < 12) break;
        const id = this.buf.readUInt32BE(0);
        const name = String.fromCharCode((id >>> 24) & 255, (id >>> 16) & 255, (id >>> 8) & 255, id & 255);
        this.codec = { codec: name, width: this.buf.readUInt32BE(4), height: this.buf.readUInt32BE(8) };
        this.buf = this.buf.subarray(12);
        this.stage = "frames";
      } else {
        if (this.buf.length < 12) break;
        const size = this.buf.readUInt32BE(8);
        if (this.buf.length < 12 + size) break;
        const ptsFlags = this.buf.readBigUInt64BE(0);
        const data = new Uint8Array(this.buf.subarray(12, 12 + size));
        this.buf = this.buf.subarray(12 + size);
        if (ptsFlags & (1n << 63n)) out.push({ type: "config", data });
        else out.push({ type: "data", keyframe: (ptsFlags & (1n << 62n)) !== 0n, pts: ptsFlags & ((1n << 62n) - 1n), data });
      }
    }
    return out;
  }
}

export type AudioPacket = { type: "config"; data: Uint8Array } | { type: "data"; pts: bigint; data: Uint8Array };

/** Canal de audio de scrcpy: id de códec (4 bytes; 0 = desactivado, 1 = error) y paquetes con cabecera de 12 bytes. */
export class AudioParser {
  private buf = Buffer.alloc(0);
  codec?: string;

  push(chunk: Uint8Array): AudioPacket[] {
    if (this.codec === "disabled" || this.codec === "error") return [];
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : Buffer.from(chunk);
    const out: AudioPacket[] = [];
    for (;;) {
      if (!this.codec) {
        if (this.buf.length < 4) break;
        const id = this.buf.readUInt32BE(0);
        this.buf = this.buf.subarray(4);
        if (id === 0 || id === 1) {
          this.codec = id === 0 ? "disabled" : "error";
          this.buf = Buffer.alloc(0);
          break;
        }
        this.codec = String.fromCharCode((id >>> 24) & 255, (id >>> 16) & 255, (id >>> 8) & 255, id & 255).replace(/\0/g, "");
      } else {
        if (this.buf.length < 12) break;
        const size = this.buf.readUInt32BE(8);
        if (this.buf.length < 12 + size) break;
        const ptsFlags = this.buf.readBigUInt64BE(0);
        const data = new Uint8Array(this.buf.subarray(12, 12 + size));
        this.buf = this.buf.subarray(12 + size);
        if (ptsFlags & (1n << 63n)) out.push({ type: "config", data });
        else out.push({ type: "data", pts: ptsFlags & ((1n << 62n) - 1n), data });
      }
    }
    return out;
  }
}

// Reproduce el audio de un espacio (canal /ws/audio/:id) con Web Audio.
// Llega como PCM s16le, 48 kHz y estéreo, así que no hace falta decodificador
// (Brave, por ejemplo, no trae AudioDecoder).
export type AudioState = "conectando" | "sonando" | "no-disponible" | "error";

const SAMPLE_RATE = 48000;
const CHANNELS = 2;
const LEAD = 0.08; // margen de reproducción (s)
const MAX_AHEAD = 0.5; // con más retraso acumulado se descartan bloques

export function audioSupported(): boolean {
  return typeof AudioContext !== "undefined";
}

/** PCM s16le intercalado a un Float32Array por canal, en [-1, 1). */
export function s16leToPlanar(bytes: Uint8Array, channels: number): Float32Array<ArrayBuffer>[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const frames = Math.floor(bytes.byteLength / (2 * channels));
  const out = Array.from({ length: channels }, () => new Float32Array(frames));
  for (let f = 0; f < frames; f++)
    for (let c = 0; c < channels; c++) out[c][f] = v.getInt16((f * channels + c) * 2, true) / 32768;
  return out;
}

function audioUrl(id: string) {
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/audio/${encodeURIComponent(id)}`;
}

/** Debe llamarse desde un clic: el AudioContext solo puede sonar tras un gesto del usuario. */
export function startAudio(id: string, onState: (s: AudioState) => void): { stop(): void } {
  const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
  void ctx.resume();
  let ws: WebSocket | undefined;
  let stopped = false;
  let nextTime = 0;
  let playing = false;
  let failsWithoutData = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const say = (s: AudioState) => {
    if (!stopped) onState(s);
  };

  const play = (pcm: Uint8Array) => {
    const planes = s16leToPlanar(pcm, CHANNELS);
    const frames = planes[0].length;
    if (frames === 0) return;
    const now = ctx.currentTime;
    if (nextTime > now + MAX_AHEAD) return; // vamos atrasados: se descarta este bloque en vez de solaparlo
    if (nextTime < now + LEAD / 2) nextTime = now + LEAD;
    const buf = ctx.createBuffer(CHANNELS, frames, SAMPLE_RATE);
    planes.forEach((p, c) => buf.copyToChannel(p, c));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(nextTime);
    nextTime += buf.duration;
    if (!playing) {
      playing = true;
      say("sonando");
    }
  };

  const finish = (s: AudioState) => {
    say(s);
    stopped = true;
    ws?.close();
    void ctx.close();
  };

  const connect = () => {
    if (stopped) return;
    say(playing ? "sonando" : "conectando");
    let gotData = false;
    const sock = new WebSocket(audioUrl(id));
    ws = sock;
    sock.binaryType = "arraybuffer";
    sock.onmessage = (ev) => {
      if (stopped) return;
      if (typeof ev.data === "string") {
        const msg = JSON.parse(ev.data) as { type: string };
        if (msg.type === "unavailable") finish("no-disponible"); // este espacio no entrega audio
        return;
      }
      const b = new Uint8Array(ev.data as ArrayBuffer);
      if (b[0] !== 1) return; // [tipo(1), pts(8)] + datos; el PCM no trae configuración
      gotData = true;
      play(b.subarray(9));
    };
    sock.onclose = () => {
      if (stopped) return;
      // La sesión de scrcpy se reabre a veces: se vuelve a conectar, salvo muchos cortes seguidos sin datos.
      failsWithoutData = gotData ? 0 : failsWithoutData + 1;
      if (failsWithoutData >= 8) return finish("error");
      retry = setTimeout(connect, 1000);
    };
  };

  connect();

  return {
    stop() {
      stopped = true;
      clearTimeout(retry);
      ws?.close();
      void ctx.close();
    },
  };
}

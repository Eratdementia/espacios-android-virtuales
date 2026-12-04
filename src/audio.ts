// Reproduce el audio Opus de un espacio (canal /ws/audio/:id) con WebCodecs y Web Audio.
export type AudioState = "conectando" | "sonando" | "no-disponible" | "error";

const SAMPLE_RATE = 48000;
const CHANNELS = 2;
const LEAD = 0.06; // margen de reproducción (s)
const MAX_AHEAD = 0.5; // si se acumula más retraso, se recorta

export function audioSupported(): boolean {
  return typeof AudioDecoder !== "undefined" && typeof EncodedAudioChunk !== "undefined" && typeof AudioContext !== "undefined";
}

function audioUrl(id: string) {
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/audio/${encodeURIComponent(id)}`;
}

/** Debe llamarse desde un clic: el AudioContext solo puede sonar tras un gesto del usuario. */
export function startAudio(id: string, onState: (s: AudioState) => void): { stop(): void } {
  const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
  void ctx.resume();
  let ws: WebSocket | undefined;
  let decoder: AudioDecoder | undefined;
  let stopped = false;
  let nextTime = 0;
  let playing = false;
  let failsWithoutData = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const play = (d: AudioData) => {
    try {
      const frames = d.numberOfFrames;
      const buf = ctx.createBuffer(d.numberOfChannels, frames, d.sampleRate);
      for (let c = 0; c < d.numberOfChannels; c++) {
        const plane = new Float32Array(frames);
        d.copyTo(plane, { planeIndex: c, format: "f32-planar" });
        buf.copyToChannel(plane, c);
      }
      const now = ctx.currentTime;
      if (nextTime < now + LEAD / 2 || nextTime > now + MAX_AHEAD) nextTime = now + LEAD;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(nextTime);
      nextTime += buf.duration;
      if (!playing) {
        playing = true;
        onState("sonando");
      }
    } finally {
      d.close();
    }
  };

  const configure = (config: Uint8Array) => {
    if (decoder && decoder.state !== "closed") decoder.close();
    decoder = new AudioDecoder({ output: play, error: () => onState("error") });
    decoder.configure({ codec: "opus", sampleRate: SAMPLE_RATE, numberOfChannels: CHANNELS, description: config });
  };

  const connect = () => {
    if (stopped) return;
    onState(playing ? "sonando" : "conectando");
    let gotData = false;
    const sock = new WebSocket(audioUrl(id));
    ws = sock;
    sock.binaryType = "arraybuffer";
    sock.onmessage = (ev) => {
      if (stopped) return;
      if (typeof ev.data === "string") {
        const msg = JSON.parse(ev.data) as { type: string };
        if (msg.type === "unavailable") {
          stopped = true; // no hay audio en este espacio: no se reintenta
          onState("no-disponible");
          sock.close();
        }
        return;
      }
      const b = new Uint8Array(ev.data as ArrayBuffer);
      const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
      const data = b.subarray(9);
      if (b[0] === 0) return configure(data);
      if (!decoder || decoder.state !== "configured") return;
      gotData = true;
      decoder.decode(new EncodedAudioChunk({ type: "key", timestamp: Number(v.getBigUint64(1)), data }));
    };
    sock.onclose = () => {
      if (stopped) return;
      // La sesión de scrcpy se reabre a veces: se vuelve a conectar, salvo cortes seguidos sin datos.
      failsWithoutData = gotData ? 0 : failsWithoutData + 1;
      // Margen para que el servidor reabra la sesión (reintenta cada 2 s, hasta 3 veces).
      if (failsWithoutData >= 8) return onState("error");
      retry = setTimeout(connect, 1000);
    };
  };

  if (typeof AudioDecoder.isConfigSupported === "function") {
    AudioDecoder.isConfigSupported({ codec: "opus", sampleRate: SAMPLE_RATE, numberOfChannels: CHANNELS })
      .then((r) => (r.supported ? connect() : onState("no-disponible")))
      .catch(() => connect());
  } else connect();

  return {
    stop() {
      stopped = true;
      clearTimeout(retry);
      ws?.close();
      if (decoder && decoder.state !== "closed") decoder.close();
      void ctx.close();
    },
  };
}

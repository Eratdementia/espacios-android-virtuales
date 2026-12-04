export type DeviceType = "celular" | "tablet";
export type Mode = "solo-uno" | "todos";
export type Status = "apagado" | "encendiendo" | "encendido" | "error";

export const SPACE_COLORS = ["gris", "azul", "verde", "ambar", "rojo", "morado", "rosa", "turquesa"] as const;
export type SpaceColor = (typeof SPACE_COLORS)[number];
export const WIDTH_MIN = 200;
export const WIDTH_MAX = 900;

export function isSpaceColor(v: unknown): v is SpaceColor {
  return typeof v === "string" && (SPACE_COLORS as readonly string[]).includes(v);
}

export interface Space {
  id: string;
  name: string;
  deviceType: DeviceType;
  avdName: string;
  status: Status;
  serial?: string;
  error?: string;
  warning?: string; // aviso al encender (memoria o disco), visible mientras arranca
  color?: SpaceColor;
  width?: number; // ancho de la tarjeta en px (WIDTH_MIN..WIDTH_MAX)
}

export type Key = "back" | "home" | "recents" | "enter" | "delete" | "volume_up" | "volume_down";

export type Action =
  | { kind: "touch"; phase: "down" | "move" | "up"; x: number; y: number } // x,y de 0 a 1
  | { kind: "text"; text: string }
  | { kind: "key"; key: Key };

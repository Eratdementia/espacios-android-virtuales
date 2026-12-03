export type DeviceType = "celular" | "tablet";
export type Mode = "solo-uno" | "todos";
export type Status = "apagado" | "encendiendo" | "encendido" | "error";

export interface Space {
  id: string;
  name: string;
  deviceType: DeviceType;
  avdName: string;
  status: Status;
  serial?: string;
  error?: string;
  warning?: string; // aviso al encender (memoria o disco), visible mientras arranca
}

export type Key = "back" | "home" | "recents" | "enter" | "delete";

export type Action =
  | { kind: "touch"; phase: "down" | "move" | "up"; x: number; y: number } // x,y de 0 a 1
  | { kind: "text"; text: string }
  | { kind: "key"; key: Key };

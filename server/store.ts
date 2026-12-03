import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { isSpaceColor, WIDTH_MAX, WIDTH_MIN, type Space } from "../shared/types.ts";

const OWN_AVD = /^espacio_[1-9]\d*$/;

/** Solo los AVD creados por esta app (espacio_<número>). Medium_Phone y cualquier otro quedan fuera. */
export function isOwnAvd(name: string): boolean {
  return OWN_AVD.test(name);
}

export function newAvdName(existing: string[]): string {
  const max = existing.filter(isOwnAvd).reduce((m, n) => Math.max(m, Number(n.slice("espacio_".length))), 0);
  return `espacio_${max + 1}`;
}

/** Lee el registro. El estado en vivo no se guarda: todo vuelve como "apagado" hasta detectarlo. */
export function loadSpaces(file: string): Space[] {
  if (!existsSync(file)) return [];
  const raw = JSON.parse(readFileSync(file, "utf8")) as Space[];
  return raw
    .filter((s) => isOwnAvd(s.avdName))
    .map(({ id, name, deviceType, avdName, color, width }) => {
      const s: Space = { id, name, deviceType, avdName, status: "apagado" };
      if (isSpaceColor(color)) s.color = color;
      if (typeof width === "number" && Number.isFinite(width)) s.width = Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, Math.round(width)));
      return s;
    });
}

/** Escritura atómica: primero a un archivo temporal, luego se renombra. */
export function saveSpaces(file: string, spaces: Space[]): void {
  mkdirSync(dirname(file), { recursive: true });
  const data = spaces.map(({ id, name, deviceType, avdName, color, width }) => ({ id, name, deviceType, avdName, color, width }));
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2));
  renameSync(tmp, file);
}

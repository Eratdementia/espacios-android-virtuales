import type { SpaceColor } from "../shared/types.ts";

/** Clases enteras (Tailwind no ve las que se construyen con plantillas). */
export const COLOR_STYLES: Record<SpaceColor, { label: string; border: string; band: string }> = {
  gris: { label: "Gris", border: "border-slate-300 dark:border-slate-600", band: "bg-slate-400 dark:bg-slate-500" },
  azul: { label: "Azul", border: "border-blue-400 dark:border-blue-500", band: "bg-blue-500" },
  verde: { label: "Verde", border: "border-emerald-400 dark:border-emerald-500", band: "bg-emerald-500" },
  ambar: { label: "Ámbar", border: "border-amber-400 dark:border-amber-500", band: "bg-amber-400" },
  rojo: { label: "Rojo", border: "border-red-400 dark:border-red-500", band: "bg-red-500" },
  morado: { label: "Morado", border: "border-violet-400 dark:border-violet-500", band: "bg-violet-500" },
  rosa: { label: "Rosa", border: "border-pink-400 dark:border-pink-500", band: "bg-pink-500" },
  turquesa: { label: "Turquesa", border: "border-teal-400 dark:border-teal-500", band: "bg-teal-500" },
};

export const DEFAULT_WIDTH = { celular: 288, tablet: 480 } as const;

import type { Action, Mode, Space } from "../shared/types.ts";

/** Lo que sabe hacer cada espacio encendido (implementado por la sesión de scrcpy). */
export interface Controller {
  send(action: Action): Promise<void>;
}

export interface DispatchResult {
  id: string;
  ok: boolean;
  error?: string;
}

export function targets(spaces: Space[], mode: Mode, selectedId: string | undefined): Space[] {
  const on = spaces.filter((s) => s.status === "encendido" && s.serial);
  if (mode === "todos") return on;
  return on.filter((s) => s.id === selectedId);
}

const KEYS = new Set(["back", "home", "recents", "enter", "delete", "volume_up", "volume_down"]);
const PHASES = new Set(["down", "move", "up"]);
const inUnit = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;

export function validateAction(a: unknown): Action {
  const x = a as Record<string, unknown> | null;
  if (x && x.kind === "touch" && PHASES.has(x.phase as string) && inUnit(x.x) && inUnit(x.y)) return x as unknown as Action;
  if (x && x.kind === "text" && typeof x.text === "string" && x.text.length > 0 && x.text.length <= 5000) return x as unknown as Action;
  if (x && x.kind === "key" && KEYS.has(x.key as string)) return x as unknown as Action;
  throw new Error("Acción no válida.");
}

/** Único punto de replicación: manda la acción a cada destino; si uno falla, los demás siguen. */
export async function dispatch(
  action: Action,
  mode: Mode,
  selectedId: string | undefined,
  deps: { spaces: () => Space[]; controllerFor: (s: Space) => Controller | undefined },
): Promise<DispatchResult[]> {
  const a = validateAction(action);
  const list = targets(deps.spaces(), mode, selectedId);
  return Promise.all(
    list.map(async (s) => {
      try {
        const c = deps.controllerFor(s);
        if (!c) throw new Error("La pantalla de este espacio aún no está conectada.");
        await c.send(a);
        return { id: s.id, ok: true };
      } catch (e) {
        return { id: s.id, ok: false, error: (e as Error).message };
      }
    }),
  );
}

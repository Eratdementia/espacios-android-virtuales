import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Action, Mode, Space } from "../shared/types.ts";
import { httpApi, type Api, type Connection, type SpacePatch } from "./api.ts";
import { AddSpaceDialog } from "./components/AddSpaceDialog.tsx";
import { ConfirmDialog } from "./components/ConfirmDialog.tsx";
import { EditSpaceDialog } from "./components/EditSpaceDialog.tsx";
import { SpaceCard } from "./components/SpaceCard.tsx";
import { TopBar } from "./components/TopBar.tsx";

type Message = { kind: "error" | "aviso"; text: string };

export default function App({ api = httpApi }: { api?: Api }) {
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [mode, setMode] = useState<Mode>("solo-uno");
  const [chosenId, setSelectedId] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<Space>();
  const [editing, setEditing] = useState<Space>();
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [messages, setMessages] = useState<Record<string, Message | undefined>>({});
  const [connected, setConnected] = useState(true);
  const conn = useRef<Connection>(undefined);

  const say = (id: string, m?: Message) => setMessages((x) => ({ ...x, [id]: m }));

  useEffect(() => {
    api.listSpaces().then(setSpaces).catch(() => {});
    conn.current = api.connect({
      onSpaces: setSpaces,
      onStatus: setConnected,
      onResult: (r) => {
        for (const x of r.results) if (!x.ok && x.error) say(x.id, { kind: "error", text: x.error });
      },
    });
    return () => conn.current?.close();
  }, [api]);

  // Si la selección desaparece, pasa al primer encendido (o al primero).
  const selectedId = spaces.some((s) => s.id === chosenId)
    ? chosenId
    : (spaces.find((s) => s.status === "encendido")?.id ?? spaces[0]?.id);

  const selectedRef = useRef(selectedId);
  const modeRef = useRef(mode);
  useEffect(() => {
    selectedRef.current = selectedId;
    modeRef.current = mode;
  }, [selectedId, mode]);

  const sendAction = useCallback((a: Action, forId?: string) => {
    conn.current?.sendAction(a, modeRef.current, forId ?? selectedRef.current);
  }, []);

  const run = async (id: string, fn: () => Promise<{ warning?: string } | void>) => {
    setBusy((b) => ({ ...b, [id]: true }));
    say(id, undefined);
    try {
      const r = await fn();
      if (r && r.warning) say(id, { kind: "aviso", text: r.warning });
    } catch (e) {
      say(id, { kind: "error", text: (e as Error).message });
    } finally {
      setBusy((b) => ({ ...b, [id]: false }));
    }
  };

  const update = async (id: string, patch: SpacePatch) => {
    const s = await api.updateSpace(id, patch);
    // Solo lo editado: el estado en vivo (status, serial) llega por WebSocket y puede ser más nuevo.
    setSpaces((x) => x.map((y) => (y.id === s.id ? { ...y, name: s.name, color: s.color, width: s.width } : y)));
  };

  const audioOk = useMemo(() => api.audioSupported(), [api]);

  const nextName = useMemo(() => {
    let n = spaces.length + 1;
    while (spaces.some((s) => s.name === `Espacio ${n}`)) n++;
    return `Espacio ${n}`;
  }, [spaces]);

  const on = spaces.filter((s) => s.status === "encendido");
  const selected = spaces.find((s) => s.id === selectedId);
  const targetsLabel =
    mode === "todos" ? `todos los encendidos (${on.length})` : selected ? `«${selected.name}»` : "el espacio seleccionado";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <TopBar
        mode={mode}
        onMode={setMode}
        onAdd={() => setAdding(true)}
        onSendText={(t) => sendAction({ kind: "text", text: t })}
        onKey={(k) => sendAction({ kind: "key", key: k })}
        targetsLabel={targetsLabel}
        connected={connected}
      />

      <main className="flex flex-wrap items-start gap-4 p-4">
        {spaces.length === 0 && <p className="text-sm text-slate-500">No hay espacios. Pulsa «+ Añadir espacio» para crear uno.</p>}
        {spaces.map((s) => (
          <SpaceCard
            key={s.id}
            space={s}
            mode={mode}
            selected={s.id === selectedId}
            busy={!!busy[s.id]}
            message={messages[s.id]}
            onSelect={() => setSelectedId(s.id)}
            onStart={() => run(s.id, () => api.startSpace(s.id))}
            onStop={() => run(s.id, () => api.stopSpace(s.id))}
            onDelete={() => setDeleting(s)}
            onEdit={() => setEditing(s)}
            onResize={(width) => run(s.id, () => update(s.id, { width }))}
            audioSupported={audioOk}
            onListen={(st) => api.listenAudio(s.id, st)}
            onAction={(a) => sendAction(a, mode === "solo-uno" ? s.id : undefined)}
          />
        ))}
      </main>

      {adding && (
        <AddSpaceDialog
          defaultName={nextName}
          onCancel={() => setAdding(false)}
          onCreate={async (name, t) => {
            const s = await api.createSpace(name, t);
            setSpaces((x) => (x.some((y) => y.id === s.id) ? x : [...x, s]));
            setAdding(false);
          }}
        />
      )}
      {editing && (
        <EditSpaceDialog
          space={editing}
          onCancel={() => setEditing(undefined)}
          onSave={async (patch) => {
            await update(editing.id, patch);
            setEditing(undefined);
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          spaceName={deleting.name}
          onCancel={() => setDeleting(undefined)}
          onConfirm={async () => {
            await api.deleteSpace(deleting.id);
            setSpaces((x) => x.filter((y) => y.id !== deleting.id));
            setDeleting(undefined);
          }}
        />
      )}
    </div>
  );
}

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../src/App.tsx";
import type { Api } from "../src/api.ts";
import type { Space } from "../shared/types.ts";

afterEach(cleanup);

function fakeApi(initial: Space[]) {
  let onSpaces: (s: Space[]) => void = () => {};
  const api: Api & { push(s: Space[]): void } = {
    listSpaces: vi.fn(async () => initial),
    createSpace: vi.fn(async (name, deviceType) => ({ id: "n", name, deviceType, avdName: "espacio_9", status: "apagado" as const })),
    startSpace: vi.fn(async () => ({})),
    stopSpace: vi.fn(async () => {}),
    deleteSpace: vi.fn(async () => {}),
    connect: vi.fn((handlers) => {
      onSpaces = handlers.onSpaces;
      return { sendAction: vi.fn(), close: vi.fn() };
    }),
    push: (s) => onSpaces(s),
  };
  return api;
}

const one: Space[] = [{ id: "a", name: "Espacio 1", deviceType: "celular", avdName: "espacio_1", status: "apagado" }];

describe("App", () => {
  it("modo inicial: Solo uno", async () => {
    render(<App api={fakeApi(one)} />);
    expect(await screen.findByRole("radio", { name: "Solo uno" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Todos" })).not.toBeChecked();
  });

  it("muestra los espacios", async () => {
    render(<App api={fakeApi(one)} />);
    expect(await screen.findByText("Espacio 1")).toBeInTheDocument();
    expect(screen.getByText("Apagado")).toBeInTheDocument();
  });

  it("+ Añadir espacio abre nombre y tipo, y crea con esos datos", async () => {
    const api = fakeApi(one);
    const u = userEvent.setup();
    render(<App api={api} />);
    await u.click(await screen.findByRole("button", { name: "+ Añadir espacio" }));
    const dlg = screen.getByRole("dialog");
    expect(within(dlg).getByLabelText("Nombre")).toBeInTheDocument();
    expect(within(dlg).getByRole("radio", { name: "Celular" })).toBeChecked();
    expect(within(dlg).getByRole("radio", { name: "Tablet" })).toBeInTheDocument();
    expect(within(dlg).getByLabelText("Nombre")).toHaveValue("Espacio 2"); // nombre sugerido
    await u.clear(within(dlg).getByLabelText("Nombre"));
    await u.type(within(dlg).getByLabelText("Nombre"), "Correo niño");
    await u.click(within(dlg).getByRole("radio", { name: "Tablet" }));
    await u.click(within(dlg).getByRole("button", { name: "Crear" }));
    expect(api.createSpace).toHaveBeenCalledWith("Correo niño", "tablet");
  });

  it("Eliminar abre una confirmación que avisa que se borran cuentas y datos", async () => {
    const u = userEvent.setup();
    render(<App api={fakeApi(one)} />);
    await u.click(await screen.findByRole("button", { name: "Eliminar" }));
    const dlg = screen.getByRole("dialog");
    expect(dlg).toHaveTextContent(/cuentas/i);
    expect(dlg).toHaveTextContent(/datos/i);
    expect(dlg).toHaveTextContent(/para siempre/i);
    expect(dlg).toHaveTextContent("Espacio 1");
  });

  it("Cancelar no llama a la API", async () => {
    const api = fakeApi(one);
    const u = userEvent.setup();
    render(<App api={api} />);
    await u.click(await screen.findByRole("button", { name: "Eliminar" }));
    await u.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }));
    expect(api.deleteSpace).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("confirmar llama a la API una sola vez, aunque se pulse dos veces", async () => {
    const api = fakeApi(one);
    let release!: () => void;
    api.deleteSpace = vi.fn(() => new Promise<void>((r) => (release = r)));
    const u = userEvent.setup();
    render(<App api={api} />);
    await u.click(await screen.findByRole("button", { name: "Eliminar" }));
    const btn = within(screen.getByRole("dialog")).getByRole("button", { name: "Eliminar para siempre" });
    await u.click(btn);
    await u.click(btn);
    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.deleteSpace).toHaveBeenCalledTimes(1);
    expect(api.deleteSpace).toHaveBeenCalledWith("a");
  });

  it("el error del servidor se muestra en la tarjeta", async () => {
    const api = fakeApi(one);
    api.startSpace = vi.fn(async () => { throw new Error("Android no terminó de arrancar a tiempo."); });
    const u = userEvent.setup();
    render(<App api={api} />);
    await u.click(await screen.findByRole("button", { name: "Encender" }));
    expect(await screen.findByText("Android no terminó de arrancar a tiempo.")).toBeInTheDocument();
  });

  it("los cambios que llegan por el servidor actualizan la tarjeta", async () => {
    const api = fakeApi(one);
    render(<App api={api} />);
    await screen.findByText("Espacio 1");
    api.push([{ ...one[0], status: "error", error: "Se cerró de forma inesperada." }]);
    expect(await screen.findByText("Se cerró de forma inesperada.")).toBeInTheDocument();
  });

  it("Escape cierra los diálogos aunque el foco haya salido de ellos", async () => {
    const api = fakeApi(one);
    const u = userEvent.setup();
    render(<App api={api} />);
    await u.click(await screen.findByRole("button", { name: "+ Añadir espacio" }));
    (document.activeElement as HTMLElement | null)?.blur();
    await u.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Eliminar" }));
    (document.activeElement as HTMLElement | null)?.blur();
    await u.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.deleteSpace).not.toHaveBeenCalled();
  });

  it("el aviso de memoria o disco se ve en la tarjeta mientras arranca", async () => {
    const api = fakeApi(one);
    render(<App api={api} />);
    await screen.findByText("Espacio 1");
    api.push([{ ...one[0], status: "encendiendo", warning: "Queda poco disco (5.0 GB libres)." }]);
    expect(await screen.findByText("Queda poco disco (5.0 GB libres).")).toBeInTheDocument();
  });
});

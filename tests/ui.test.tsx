// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
    updateSpace: vi.fn(async (id, patch) => ({ ...initial.find((x) => x.id === id)!, ...patch })),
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

describe("Editar espacio", () => {
  it("el lápiz abre Editar espacio con el nombre actual", async () => {
    const u = userEvent.setup();
    render(<App api={fakeApi(one)} />);
    await u.click(await screen.findByRole("button", { name: "Editar «Espacio 1»" }));
    const dlg = screen.getByRole("dialog");
    expect(within(dlg).getByLabelText("Nombre")).toHaveValue("Espacio 1");
    expect(within(dlg).getAllByRole("radio")).toHaveLength(8);
    expect(within(dlg).getByRole("radio", { name: "Gris" })).toBeChecked();
  });

  it("guardar llama a updateSpace con nombre y color", async () => {
    const api = fakeApi(one);
    const u = userEvent.setup();
    render(<App api={api} />);
    await u.click(await screen.findByRole("button", { name: "Editar «Espacio 1»" }));
    const dlg = screen.getByRole("dialog");
    await u.clear(within(dlg).getByLabelText("Nombre"));
    await u.type(within(dlg).getByLabelText("Nombre"), "Correo");
    await u.click(within(dlg).getByRole("radio", { name: "Azul" }));
    await u.click(within(dlg).getByRole("button", { name: "Guardar" }));
    expect(api.updateSpace).toHaveBeenCalledTimes(1);
    expect(api.updateSpace).toHaveBeenCalledWith("a", { name: "Correo", color: "azul" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("Correo")).toBeInTheDocument();
  });

  it("Cancelar no llama a la API", async () => {
    const api = fakeApi(one);
    const u = userEvent.setup();
    render(<App api={api} />);
    await u.click(await screen.findByRole("button", { name: "Editar «Espacio 1»" }));
    await u.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.updateSpace).not.toHaveBeenCalled();
  });

  it("la tarjeta usa el ancho guardado", async () => {
    render(<App api={fakeApi([{ ...one[0], width: 350 }, { ...one[0], id: "b", name: "Otro" }])} />);
    expect((await screen.findByRole("article", { name: "Espacio 1" })).style.width).toBe("350px");
    expect(screen.getByRole("article", { name: "Otro" }).style.width).toBe("288px");
  });

  it("el asa ajusta el ancho y guarda al soltar", async () => {
    const api = fakeApi(one);
    render(<App api={api} />);
    const handle = await screen.findByRole("separator", { name: "Cambiar tamaño" });
    fireEvent.pointerDown(handle, { clientX: 0, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 50, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 100, pointerId: 1 });
    expect(api.updateSpace).not.toHaveBeenCalled();
    expect(screen.getByRole("article", { name: "Espacio 1" }).style.width).toBe("388px");
    fireEvent.pointerUp(handle, { clientX: 100, pointerId: 1 });
    expect(api.updateSpace).toHaveBeenCalledTimes(1);
    expect(api.updateSpace).toHaveBeenCalledWith("a", { width: 388 });
  });

  it("el asa parte del ancho visible, no del guardado", async () => {
    const api = fakeApi([{ ...one[0], width: 900 }]);
    render(<App api={api} />);
    const art = await screen.findByRole("article", { name: "Espacio 1" });
    art.getBoundingClientRect = () => ({ width: 300, height: 500, x: 0, y: 0, top: 0, left: 0, right: 300, bottom: 500, toJSON() {} }) as DOMRect;
    const handle = screen.getByRole("separator", { name: "Cambiar tamaño" });
    fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 400, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientX: 400, pointerId: 1 });
    expect(api.updateSpace).toHaveBeenCalledWith("a", { width: 200 });
  });

  it("la respuesta del PATCH no pisa un estado más nuevo", async () => {
    const api = fakeApi(one); // updateSpace responde con status "apagado"
    const u = userEvent.setup();
    render(<App api={api} />);
    await screen.findByText("Espacio 1");
    act(() => api.push([{ ...one[0], status: "encendiendo" }]));
    await u.click(screen.getByRole("button", { name: "Editar «Espacio 1»" }));
    await u.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("Encendiendo…")).toBeInTheDocument();
  });
});

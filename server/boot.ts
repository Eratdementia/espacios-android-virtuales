/** Arranque tolerante: si crear el primer espacio o consultar adb falla, el panel abre igual y muestra el resto. */
export async function initialize(
  manager: { ensureFirstSpace(): Promise<void>; refresh(): Promise<void> },
  log: (msg: string) => void = console.error,
): Promise<void> {
  try {
    await manager.ensureFirstSpace();
  } catch (e) {
    log(`No se pudo crear el primer espacio: ${(e as Error).message}`);
  }
  try {
    await manager.refresh();
  } catch (e) {
    log(`No se pudo consultar los emuladores (adb): ${(e as Error).message}`);
  }
}

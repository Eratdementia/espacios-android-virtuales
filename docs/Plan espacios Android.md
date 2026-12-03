# Espacios Android Virtuales: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Marca cada casilla al terminarla.

**Goal:** Panel web local para crear, encender, controlar y eliminar Android reales en la Mac.

**Architecture:** Un servidor Node en 127.0.0.1 maneja `avdmanager`, `emulator` y `adb`; transmite video y control con el servidor de scrcpy. Una página React muestra los espacios y manda las acciones por WebSocket.

**Tech Stack:** Node 20+, TypeScript, React, Vite, Tailwind, ws, Vitest, librerías @yume-chan (scrcpy/adb), WebCodecs.

**Spec:** `docs/Diseno espacios Android.md` (copiarlo ahí en la tarea 1).

## Global Constraints
- macOS 27.2.1, Apple M4, 16 GB. Proyecto en `~/Proyectos/espacios-android-virtuales`.
- Imagen: `system-images;android-35;google_apis_playstore;arm64-v8a`. 2048 MB y 2 núcleos por espacio.
- AVD propios con prefijo `espacio_`. `Medium_Phone` y cualquier otro AVD nunca se listan, modifican ni borran.
- Inicio con 1 espacio. Tipos: Celular o Tablet. Modo inicial: "Solo uno". Textos de la interfaz en español.
- Servidor solo en 127.0.0.1; rechaza peticiones y WebSocket con otro Origin o Host.
- Nunca pedir ni guardar contraseñas. No borrar archivos del usuario para liberar disco.
- Antes de instalar, verificar qué existe y reportar versión.

## Review Focus
1. Disco insuficiente al crear: se rechaza con mensaje y no queda un AVD a medias.
2. Eliminar un espacio encendido: se apaga primero, luego se borra.
3. Un emulador que se cierra o no arranca: el espacio muestra "Apagado" o error y los demás siguen.
4. Nombres repetidos, vacíos o con acentos y símbolos: el nombre visible nunca se usa como ruta ni comando.
5. Recargar la página o reiniciar el servidor con emuladores encendidos: se reconocen, no se duplican.

## Archivos
`server/{sdk,store,spaces,emulator,stream,dispatch,http}.ts`, `src/{App.tsx,api.ts}`, `src/components/{TopBar,SpaceCard,Screen,AddSpaceDialog,ConfirmDialog}.tsx`, `shared/types.ts`, `tests/`.

## Tipos compartidos (`shared/types.ts`)
```ts
type DeviceType = "celular" | "tablet";
type Mode = "solo-uno" | "todos";
type Status = "apagado" | "encendiendo" | "encendido" | "error";
interface Space { id: string; name: string; deviceType: DeviceType; avdName: string; status: Status; serial?: string }
type Action =
  | { kind: "touch"; phase: "down"|"move"|"up"; x: number; y: number }   // x,y de 0 a 1
  | { kind: "text"; text: string }
  | { kind: "key"; key: "back"|"home"|"recents"|"enter"|"delete" };
```

---

### Task 1: Preparación y prueba de viabilidad
**Produces:** rutas del SDK verificadas; decisión escrita en `docs/spike.md`.
- [ ] Verificar `df -h /`, `node -v`, `git --version`, `~/Library/Android/sdk`, `cmdline-tools`, `emulator`, `adb`. Instalar solo lo que falte (cmdline-tools desde el SDK Manager de Android Studio).
- [ ] Si hay menos de 15 GB libres, detenerse y avisar.
- [ ] Instalar la imagen de Android 35 con `sdkmanager`; aceptar licencias solo con el sí del usuario.
- [ ] Crear `espacio_prueba1` y `espacio_prueba2`, arrancarlos con `emulator -avd <n> -no-window -no-audio -memory 2048 -cores 2`. Esperado: `adb shell getprop sys.boot_completed` da `1` en ambos.
- [ ] Prueba desechable: video de ambos en el navegador, y el mismo toque y el texto `canción niño` enviados a los dos. Esperado: ambos reaccionan.
- [ ] Anotar memoria, disco y fluidez en `docs/spike.md`. **Detenerse y mostrar el resultado al usuario antes de seguir.** Borrar los dos AVD de prueba.

### Task 2: Proyecto y registro de espacios
**Produces:** `loadSpaces(file): Space[]`, `saveSpaces(file, spaces)`, `newAvdName(existing: string[]): string`, `isOwnAvd(name): boolean`.
- [ ] Crear proyecto Vite react-ts con Tailwind y Vitest; `git init`.
- [ ] Pruebas que fallan: `isOwnAvd("Medium_Phone") === false`; `isOwnAvd("espacio_1") === true`; `newAvdName(["espacio_1"]) === "espacio_2"`; guardar y leer conserva el nombre `Niño & "test"`; archivo inexistente devuelve `[]`.
- [ ] Implementar en `server/store.ts`; correr `npx vitest run`. Esperado: PASS. Commit.

### Task 3: Ciclo de vida
**Consumes:** `store.ts`. **Produces:** `createSpace(name, deviceType)`, `startSpace(id)`, `stopSpace(id)`, `deleteSpace(id)`, `listSpaces()`, `ensureFirstSpace()`; comandos ejecutados con `execFile` y un ejecutor inyectable.
- [ ] Pruebas con ejecutor falso: primer arranque crea solo `Espacio 1`; nombre vacío se rechaza; con menos de 8 GB libres `createSpace` falla y no registra nada; si `avdmanager` falla no queda registro; borrar encendido llama a apagar antes que borrar; borrar un AVD sin prefijo lanza error; al reiniciar, un emulador activo se reconoce por su nombre AVD.
- [ ] Prueba: salida inesperada del proceso deja `status` en `apagado` o `error`.
- [ ] Implementar; encender avisa si la memoria estimada supera 4 espacios. PASS y commit.

### Task 4: API, video y control
**Consumes:** Task 3 y lo aprendido en Task 1. **Produces:** `GET/POST /api/spaces`, `POST /api/spaces/:id/{start,stop}`, `DELETE /api/spaces/:id`, `WS /ws`; `targets(spaces, mode, selectedId): Space[]`; `dispatch(action, mode, selectedId)`.
- [ ] Pruebas: `todos` devuelve solo los encendidos; `solo-uno` devuelve el seleccionado si está encendido, si no `[]`; un destino que falla no impide los demás; Origin o Host ajeno recibe 403.
- [ ] Implementar `dispatch.ts` como único punto de replicación, `http.ts` y `stream.ts`. Texto con acentos mediante portapapeles y pegar si la inyección directa falla.
- [ ] PASS y commit.

### Task 5: Interfaz
**Consumes:** API de Task 4.
- [ ] Pruebas de componentes: botón `+ Añadir espacio` abre nombre y tipo; `Eliminar` abre confirmación que dice que se borran cuentas y datos; `Cancelar` no llama a la API; confirmar la llama una vez; modo inicial `Solo uno`.
- [ ] Implementar barra (modo, `+ Añadir espacio`), tarjetas (pantalla, Encender/Apagar, Seleccionar, Eliminar, Atrás, Inicio, Recientes) y teclado. Los mensajes de error del servidor se muestran en la tarjeta.
- [ ] PASS, `npm run build` sin errores, commit.

### Task 6: Arranque y verificación real
- [ ] `npm start` levanta servidor y página; crear `Abrir Espacios.command` con ese comando.
- [ ] En la Mac: 1 espacio inicial; + crea otro; los datos sobreviven al reinicio; Solo uno cambia uno; Todos cambia los encendidos; cancelar y aceptar eliminar; recargar no duplica; `Medium_Phone` sigue en `emulator -list-avds`.
- [ ] Reportar URL, comando, memoria con 1, 2 y 3 encendidos y cualquier punto sin cumplir. Commit.

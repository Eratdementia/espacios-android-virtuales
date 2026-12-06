# Espacios Android Virtuales (Windows) - documento único

> **Para Claude:** este documento reúne el diseño aprobado, el plan y el estado real. Háblale al usuario en español. Ejecuta el plan tarea por tarea y no avances de la Tarea 1 sin mostrar el resultado. Nunca pidas contraseñas. No toques AVD ni carpetas que no sean de este proyecto.

## Estado actual (6 de diciembre de 2026)
- PC: Windows 11 Home Insider 26340, Ryzen 9 7940HS, RTX 4070 Laptop, 16 GB RAM, unos 56 GB libres en C:.
- Hecho: WHPX activado, firmware con virtualización, Node v26.14.0, npm 11.21.3, Git 2.45.1, Java 23, Android Studio con SDK (emulador, platform-tools, cmdline-tools) en `%LOCALAPPDATA%\Android\Sdk`.
- Hecho: imagen `system-images;android-35;google_apis_playstore;x86_64` instalada; AVD `espacio_prueba1` y `espacio_prueba2` creados y funcionando a la vez (puertos 5554 y 5556, `-gpu host -memory 2048 -cores 2`).
- Existe `Medium_Phone_API_37.0` (Android 17, pide 4 GB de RAM): no tocarlo.
- Medido: con 2 equipos encendidos y otras apps abiertas, la memoria llegó al 93%. Realista: 2 o 3 encendidos a la vez. Falta medir con 3 y todo lo demás cerrado.
- Falta: prueba de video en navegador y de un mismo toque y texto a todos los equipos (resto de la Tarea 1), y luego las Tareas 2 a 6.

## Lecciones ya comprobadas (aplícalas en el código)
- Los `.bat` del SDK (`sdkmanager.bat`, `avdmanager.bat`) parten los argumentos en `;`. Hay que pasar el paquete con comillas dobles incluidas, por ejemplo `'"system-images;android-35;google_apis_playstore;x86_64"'` en PowerShell, o su equivalente con `shell: true` en Node, con argumentos validados.
- `sdkmanager` ahora avisa que está en desuso y delega en la herramienta nueva de Android; verifica que siga funcionando.
- `Get-WindowsOptionalFeature` necesita PowerShell como administrador.
- La carpeta del proyecto está en `C:\Users\erat_\Documents\espacios-android-virtuales` (el plan decía `C:\Proyectos`; usa la de Documentos). Ahí está `tarea1-verificar.ps1` (revisión de solo lectura).

---

# PARTE 1: DISEÑO

# Diseño: espacios Android reales en tu PC con Windows, con botón +

**Estado:** aprobado el 3 de diciembre de 2026. **Tamaño:** proyecto pequeño.

## Para qué
Manejar tus correos y probar apps en Android separados, vistos juntos. Empiezas con 1 y agregas más cuando quieras.
Esto sustituye la simulación web del documento original.

## Tu equipo (según tu captura)
- Windows 64 bits, AMD Ryzen 9 7940HS, NVIDIA RTX 4070 Laptop, 16 GB de RAM (15.3 utilizables).
- Disco: 546 GB usados de 715 GB (unos 169 GB libres).
- Ya no se usa la Mac ni Medium_Phone.

## Objetivos
- Empezar con 1 espacio; botón **+** para crear más, cada uno con sus cuentas y datos.
- Botón **Eliminar** en cada espacio, con confirmación que avisa que sus cuentas y datos se borran para siempre.
- Encender y apagar cada espacio.
- Modo "Solo uno" y modo "Todos al mismo tiempo" (toques, deslizamientos y texto).
- Abrir todo con un solo paso: un lanzador `Espacios Android.exe` (doble clic arranca el servidor local y abre el panel en el navegador).

## Fuera de alcance
- Mini-apps simuladas, publicar en internet, y macros.
- Escribir tus contraseñas: eso lo haces tú.
- Tocar o borrar AVD o proyectos que ya tengas.

## Opciones consideradas
1. 4 creados y 2 encendidos: más fluido, pero el modo simultáneo llega solo a 2.
2. 4 encendidos: tu elección anterior; ahora se sustituye por espacios a demanda.
3. Un equipo con 4 correos: ligero, sin espacios separados.

**Cambio que pediste:** 1 espacio al inicio y botón + para más. Para tener + y Eliminar se programa
un panel web local propio; escrcpy solo, tal como lo investigué, no ofrece ese flujo comprobado.

## Diseño propuesto (decisiones mías, puedes cambiarlas)
- Android 15 x86_64 con Play Store, 2 GB de RAM y 2 núcleos por equipo, usando la GPU de la PC. Requiere activar la Plataforma de hipervisor de Windows (WHPX), que pide permisos de administrador y reiniciar.
- Al pulsar + eliges nombre y tipo: Celular o Tablet.
- Emulador oficial de Android y un panel web local que muestra las pantallas y envía toques y texto
  (reutilizando componentes de scrcpy cuando se pueda).
- Sin tope fijo al crear; antes de crear o encender se avisa si falta disco o memoria.
- Proyecto y arranque en C:\Proyectos\espacios-android-virtuales.

## Riesgos y cómo se resuelven
- **Control simultáneo:** se prueba primero con 2 equipos antes de construir el resto.
- **Escritura:** acentos y ñ pueden fallar al replicarse; se prueban.
- **Disco:** cada espacio puede usar de 4 a 8 GB (estimación). Para pasar de 1 o 2, tu disco alcanza de sobra. Tú decides qué borrar.
- **Memoria:** con 16 GB de RAM calculo 3 encendidos cómodos y 4 al límite, porque Windows gasta más memoria. Puedes crear más y dejarlos apagados.
- **Apps:** algunas (bancos, por ejemplo) pueden rechazar un emulador.
- **Correo:** en modo simultáneo, "Enviar" envía desde todos los encendidos. El modo inicial será "Solo uno".

## Se considera terminado cuando
- Al abrir por primera vez hay 1 espacio; + crea otro.
- Eliminar pide confirmación; cancelar no borra nada, aceptar borra solo ese espacio.
- Cada uno conserva sus datos después de reiniciar.
- En "Solo uno" cambia un equipo; en "Todos" cambian los encendidos.
- Cualquier AVD que ya tengas sigue intacto.


---

# PARTE 2: PLAN

# Espacios Android Virtuales: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Marca cada casilla al terminarla.

**Goal:** Panel web local para crear, encender, controlar y eliminar Android reales en la PC.

**Architecture:** Un servidor Node en 127.0.0.1 maneja `avdmanager`, `emulator` y `adb`; transmite video y control con el servidor de scrcpy. Una página React muestra los espacios y manda las acciones por WebSocket.

**Tech Stack:** Node 20+, TypeScript, Node SEA (lanzador .exe), React, Vite, Tailwind, ws, Vitest, librerías @yume-chan (scrcpy/adb), WebCodecs.

**Spec:** `docs/Diseno espacios Android.md` (copiarlo ahí en la tarea 1).

## Global Constraints
- Windows x64, Ryzen 9 7940HS, RTX 4070, 16 GB RAM, ~169 GB libres. Proyecto en `C:\Proyectos\espacios-android-virtuales`. Comandos con `execFile`; los `.bat` del SDK (`sdkmanager`, `avdmanager`) se llaman con `shell: true` y argumentos validados.
- Imagen: `system-images;android-35;google_apis_playstore;x86_64`. 2048 MB y 2 núcleos por espacio.
- AVD propios con prefijo `espacio_`. Cualquier otro AVD nunca se listan, modifican ni borran.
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
- [ ] Verificar espacio libre (`Get-PSDrive C`), `node -v`, `git --version`, `%LOCALAPPDATA%\Android\Sdk`, `cmdline-tools`, `emulator`, `adb`. Instalar solo lo que falte (cmdline-tools desde el SDK Manager de Android Studio).
- [ ] Si hay menos de 30 GB libres, detenerse y avisar.
- [ ] Comprobar WHPX con `systeminfo` o `Get-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform`. Si falta, pedir al usuario aprobar activarla (administrador y reinicio) antes de seguir; no activarla sin su sí.
- [ ] Instalar la imagen de Android 35 con `sdkmanager`; aceptar licencias solo con el sí del usuario.
- [ ] Crear `espacio_prueba1` y `espacio_prueba2`, arrancarlos con `emulator -avd <n> -no-window -no-audio -gpu host -memory 2048 -cores 2`. Esperado: `adb shell getprop sys.boot_completed` da `1` en ambos.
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
- [ ] `npm start` levanta servidor y página; generar `Espacios Android.exe` con Node SEA (arranca el servidor, abre `http://127.0.0.1:<puerto>` y se cierra con el servidor). Probar con doble clic y con la carpeta movida de lugar.
- [ ] En la Mac: 1 espacio inicial; + crea otro; los datos sobreviven al reinicio; Solo uno cambia uno; Todos cambia los encendidos; cancelar y aceptar eliminar; recargar no duplica; los AVD previos siguen en `emulator -list-avds`.
- [ ] Reportar URL, comando, memoria con 1, 2 y 3 encendidos y cualquier punto sin cumplir. Commit.

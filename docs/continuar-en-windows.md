# Continuar el proyecto en Windows

Nota para Claude (o quien siga el trabajo) en una laptop Windows. El proyecto se empezó en una Mac con Apple Silicon. Este archivo reúne lo que no se deduce del código: qué se acordó, qué falta y qué reglas hay que respetar.

**Primer paso:** lee este archivo completo y pregunta antes de empezar cualquier cambio.

## Qué es

Es un panel web local para crear, encender y usar varios Android virtuales ("espacios") desde el navegador, cada uno en su tarjeta. Cada tarjeta muestra:
- video en vivo;
- toques, teclado y botones Atrás/Inicio/Recientes;
- volumen;
- sonido con el botón 🔇/🔊;
- nombre, color y tamaño editables.

Funciona así:
- Un servidor Node (`server/`) usa el SDK de Android: `avdmanager`, `emulator` y `adb`.
- `scrcpy-server` (está en `vendor/`) manda el video, el audio y el control.
- Una interfaz en React (`src/`) habla con el servidor por HTTP y WebSocket.
- La lista de espacios se guarda en `data/spaces.json`. Ese archivo es local y no va a git.

**Stack:** Node + TypeScript (tsx), React 19, Vite, Tailwind 4, Vitest y ws.

**Comandos:**
- `npm install`
- `npm test`: más de 120 pruebas.
- `npx tsc -b`
- `npx oxlint`
- `npm start`: compila y abre el servidor en `http://127.0.0.1:8787`.

**Más documentación:**
- `docs/Diseno espacios Android.md`: diseño original.
- `docs/spike.md`: pruebas iniciales en la Mac.
- `docs/superpowers/specs/` y `docs/superpowers/plans/`: diseño y plan de cada función añadida después.

## Estado al 4 de diciembre de 2026

Todo lo anterior está terminado y subido a GitHub, en la rama `main`.

Detalles técnicos que importan:
- El audio viaja en PCM (`audio_codec=raw`) y no en Opus, porque Brave no tiene `AudioDecoder`. No lo cambies sin hablarlo.
- La captura de audio usa `audio_source=output`. Funciona aunque el emulador arranque con `-no-audio`.
- El volumen de Android empieza bajo. Los botones Vol −/Vol + lo suben.

## Estado al 6 de diciembre de 2026: versión Windows hecha (rama `windows`)

El usuario dio autorización total para continuar sin preguntar. Se hizo en la laptop Windows
(Ryzen 9 7940HS, 16 GB, WHPX activo):
- `server/sdk.ts`: `defaultTools(platform, env, home)`, `systemImage()`, `toShellCommand()` / `execPlan()`
  (lista blanca para `avdmanager.bat`), `stopHint()`, `windowsHide` en el emulador. Pruebas en `tests/sdk-platform.test.ts`.
- `Abrir Espacios.bat` + `scripts/abrir-espacios.ps1`; `Instalar Espacios.bat` + `scripts/instalar-espacios.ps1`.
  Los `.ps1` llevan BOM UTF-8 (PowerShell 5.1 los lee mal sin él) y `.gitattributes` fuerza CRLF.
- `docs/instalar-windows.md` y `README.md` en español.
- Verificado en esta PC: instalador repetido sin romper nada; «Espacio 1» creado con `avdmanager.bat`;
  video, toques, Inicio/Recientes y el texto «canción niño»; crear y eliminar una tablet con nombre
  `Prueba Ñandú & "x"`; Apagar; el lanzador abre el panel. `Medium_Phone_API_37.0`,
  `espacio_prueba1` y `espacio_prueba2` siguen intactos (los dos de prueba son de la Tarea 1; se pueden borrar a mano).
- Falta: probar el instalador en una PC limpia (la del amigo), oír el audio, y medir memoria con 2 y 3 encendidos.
  Con 1 encendido, `qemu-system-x86_64-headless` usa unos 2,7 GB.
- La rama `windows` se subió y se unió a `main` (pull request #1).
- 12 de diciembre: `ESPACIOS_AVD_HOME` elige la carpeta de los espacios solo para el panel. En esta PC es
  `D:\EspaciosAndroid\avd` (variable de usuario), y «Espacio 1» se movió ahí. El disco libre se mide en esa carpeta.
  También se arreglaron los acentos de `server/sdk.ts`, que PowerShell había estropeado («CiÃ©rralo»).
  Regla: no reescribir archivos con `Get-Content`/`Set-Content` de PowerShell 5.1; usar Node o el editor.

## Diseño de la versión Windows (ya implementado)

El usuario quiere usar el panel en una laptop Windows Intel/AMD de 16 GB.

Hoy el código solo funciona en Mac. Los puntos atados a la Mac son:

| Lugar | En Mac | En Windows |
|---|---|---|
| `server/sdk.ts` `defaultTools()` | SDK en `~/Library/Android/sdk` | `%LOCALAPPDATA%\Android\Sdk` (o `ANDROID_HOME`) |
| ejecutables | `adb`, `emulator` | `adb.exe`, `emulator.exe` |
| `avdmanager` | `/opt/homebrew/bin/avdmanager` (Homebrew) | `cmdline-tools\latest\bin\avdmanager.bat` |
| `SYSTEM_IMAGE` | `...;google_apis_playstore;arm64-v8a` | `...;google_apis_playstore;x86_64` |
| lanzar el emulador | `spawn` normal | añadir `windowsHide: true` |
| lanzador | `Abrir Espacios.command` (zsh) | `Abrir Espacios.bat` nuevo |
| ruta en `freeDiskGB` | `homedir()` | comprobar que `statfs` funciona en la unidad correcta |

Detalles del diseño:
- El sistema operativo se detecta con `process.platform === "win32"`. No se mantienen dos copias del código.
- `avdmanager.bat` solo se puede ejecutar a través de un shell. Hay que pasarle únicamente argumentos que cumplan una lista blanca de caracteres (nombres `espacio_N`, perfiles fijos), para que no se pueda inyectar ningún comando. Hoy todo se ejecuta sin shell, así que **esta es la parte delicada**.
- Escribir `docs/instalar-windows.md` con los pasos para el usuario:
  - Node LTS, Git y Android Studio, o solo las command-line tools;
  - la imagen x86_64 con Play Store;
  - la aceleración del emulador (WHPX o Hyper-V activado en "Características de Windows").
- Añadir pruebas de `defaultTools()` y de la lista blanca, con la plataforma simulada.

### Script de instalación (decidido: va en el mismo trabajo que la versión Windows)

Un amigo del usuario también lo quiere en su laptop Windows. Por eso el usuario decidió (4 de diciembre de 2026) hacer, **junto con la versión Windows**, un script de instalación de un solo doble clic. Todavía no es un `.exe`.

- **`Instalar Espacios.bat`**, que conviene que llame a un `.ps1`. En la raíz del repo y debe:
  - comprobar que la virtualización (WHPX o Hyper-V) está activa; si no, explicar en español cómo activarla y salir;
  - instalar lo que falte: Node LTS (con `winget`) y las command-line tools del SDK de Android;
  - con `sdkmanager`, instalar `platform-tools`, `emulator` y la imagen `system-images;android-35;google_apis_playstore;x86_64`, y aceptar las licencias;
  - hacer `npm install` y `npm run build`;
  - crear un acceso directo "Espacios Android" en el escritorio que abra `Abrir Espacios.bat`.
- Tiene que poder repetirse sin romper nada: lo ya instalado se salta.
- Avisa antes de empezar de que descargará varios GB.
- Así la persona no necesita Git: basta con bajar el ZIP del repo (o clonarlo) y hacer doble clic.
- Pruébalo primero en la laptop del usuario y después con el amigo.
- `docs/instalar-windows.md` explica los mismos pasos para quien prefiera hacerlo a mano.
- Para darle acceso al amigo: GitHub → Settings → Collaborators. El repo es privado.

Hay cosas que no se pueden pasar de la Mac a Windows:
- **Los espacios ya creados**, porque son AVD arm64. En Windows se crean de nuevo desde el panel.
- **`node_modules`:** hay que hacer `npm install` de nuevo.

## Otros pendientes (no empezar sin que el usuario lo pida)

- **Instalador `.exe` con asistente** (y página de descarga), para cuando lo quieran más personas. Aplazado: sin firma digital Windows muestra "Windows protegió su PC".
- **Botón de IA** en las tarjetas. Es una idea anotada y todavía no tiene diseño.
- **Detalles menores del audio:**
  - el botón queda en rojo si se silencia mientras conecta;
  - `startAudio` no tiene pruebas unitarias.

## Reglas acordadas con el usuario

- Responder siempre en **español**.
- El servidor escucha solo en `127.0.0.1` y rechaza peticiones con otro `Origin` u otro `Host`. No hay que abrirlo a la red.
- No tocar AVD que no sean `espacio_N`, como `Medium_Phone` u otros del usuario. `isOwnAvd()` lo garantiza.
- No borrar archivos del usuario para liberar disco.
- No pedir ni guardar contraseñas.
- **No hacer `git push` sin que el usuario lo pida.** Los commits locales sí se pueden hacer.
- La forma de trabajar es diseño → plan → TDD (prueba que falla, código, prueba que pasa) → revisión final.

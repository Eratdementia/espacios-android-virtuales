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

## Lo que falta: la versión Windows (diseño propuesto, NO aprobado)

El usuario quiere usar el panel en una laptop Windows Intel/AMD de 16 GB. Este diseño se propuso pero **no se aprobó**: preséntalo, ajústalo con el usuario y espera su "sí" antes de programar.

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

Hay cosas que no se pueden pasar de la Mac a Windows:
- **Los espacios ya creados**, porque son AVD arm64. En Windows se crean de nuevo desde el panel.
- **`node_modules`:** hay que hacer `npm install` de nuevo.

## Otros pendientes (no empezar sin que el usuario lo pida)

- **Instalador o página de descarga**, para que otras personas creen sus propios espacios en su PC. El usuario lo aplazó.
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

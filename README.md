# Espacios Android

Panel web local para crear, encender y usar varios Android virtuales ("espacios") desde el navegador,
cada uno en su tarjeta: video en vivo, toques, teclado, botones Atrás/Inicio/Recientes, volumen y sonido.

## Windows

Doble clic en **`Instalar Espacios.bat`** y luego en el acceso directo **Espacios Android** del escritorio.
Detalles y forma manual: [docs/instalar-windows.md](docs/instalar-windows.md).

## Mac (Apple Silicon)

Doble clic en `Abrir Espacios.command` (o `npm start`). Ver [docs/spike.md](docs/spike.md).

## Desarrollo

```
npm install
npm test        # pruebas (Vitest)
npx tsc -b      # tipos
npx oxlint      # lint
npm start       # compila y abre http://127.0.0.1:8787
```

El servidor (`server/`) usa `avdmanager`, `emulator` y `adb` del SDK de Android y `scrcpy-server` (`vendor/`).
La interfaz está en `src/`. Diseño y planes en `docs/`.

# Tarea 1: preparación y prueba de viabilidad

**Fecha:** 3 de diciembre de 2026. **Resultado:** viable. Se puede seguir con la Tarea 2.

## Lo que ya había (nada se instaló salvo la imagen)
| Elemento | Estado |
|---|---|
| Disco libre | 18 GB al empezar (12 GB con los 2 de prueba creados) |
| Node / npm | v26.8.2 / 11.19.1 |
| git | 2.54.0 |
| SDK | `~/Library/Android/sdk` |
| cmdline-tools | No en el SDK; sí vía Homebrew (`/opt/homebrew/bin/sdkmanager` y `avdmanager`, versión 20.0). No hizo falta instalarlas. |
| emulator | 37.3.10 |
| adb | 1.0.41 (platform-tools 37.0.3) |
| Java | Temurin 25.0.3 |
| scrcpy | No instalado |

**Instalado:** `system-images;android-35;google_apis_playstore;arm64-v8a` (revisión 9), 2,2 GB.
No pidió licencias nuevas: las de Google ya estaban aceptadas en el SDK.

## Detalles técnicos que la Tarea 3 debe usar
- `sdkmanager` de Homebrew: pasar `--sdk_root=$HOME/Library/Android/sdk`.
- `avdmanager` de Homebrew ignora `--sdk_root` y `ANDROID_SDK_ROOT`. Funciona con
  `AVDMANAGER_OPTS="-Dcom.android.sdkmanager.toolsdir=$HOME/Library/Android/sdk/cmdline-tools/latest"`.
  Avisa de "SDK XML version 4"; es inofensivo.
- `avdmanager create avd -d pixel_6` deja `PlayStore.enabled=no`, 4 núcleos y 1080x2400. Después de crear hay que
  editar `config.ini`: `PlayStore.enabled=yes`, `hw.cpu.ncore=2`, `hw.ramSize=2048M`,
  `hw.lcd.width=720`, `hw.lcd.height=1600`, `hw.lcd.density=320`.
- Arranque: `emulator -avd <n> -no-window -no-audio -memory 2048 -cores 2`. Unos **30 s** hasta `sys.boot_completed=1`.
- Reconocer un emulador encendido: `adb -s <serial> emu avd name` devuelve el nombre del AVD.

## Prueba desechable (servidor Node en 127.0.0.1:8765, solo con adb)
| Prueba | Resultado |
|---|---|
| Ver las 2 pantallas en el navegador | OK, con capturas `screencap` en bucle: 170–440 ms por imagen (unas 3 por segundo). Sirve para probar, no para usarlo cómodo. |
| Mismo toque a los 2 | OK: ambos abrieron la búsqueda. 80–240 ms. |
| Teclas Atrás/Inicio a los 2 | OK |
| Texto sin acentos (`input text`) | OK en ambos |
| Texto `canción niño` con `input text` | **Falla** en ambos (Android no acepta caracteres fuera del teclado virtual). |
| Texto `canción niño` con teclas muertas | **OK** en ambos: ó = Alt derecha + E y luego o; ñ = Alt derecha + N y luego n (`input keycombination`). |
| Petición con Host ajeno | 403 |

Observaciones:
- La primera letra se perdió cuando se envió justo después del toque, antes de que el campo abriera.
  El envío de texto debe ir en orden por dispositivo; es un tema de espera, no de acentos.
- Las combinaciones con Alt, si no hay un campo de texto activo, abren atajos de apps (se abrieron Calendario y Google).
  Solo deben enviarse para escribir texto.
- El shell de Android 35 no tiene comando de portapapeles (`cmd clipboard` sin implementación), así que
  "portapapeles y pegar" necesita el servidor de scrcpy.

## Memoria, CPU y disco con 2 encendidos
- Memoria por emulador: 1,5–1,9 GB. Total 3,2 GB. Memoria libre del sistema: 37 %.
- Intercambio (swap) en uso: 2,1 GB de 2,5 GB (puede venir de antes).
- CPU: unos 80 % ocupada con 2 encendidos y capturas en bucle; baja sin capturas.
- Disco: cada AVD ocupa 0,8 GB recién creado y 1,2 GB tras el primer arranque; crecerá con cuentas y apps.
- Con 16 GB, 3 encendidos parece el máximo cómodo; 4 es posible con más intercambio.

## Decisión
1. **Seguir con el plan.** Crear, arrancar, reconocer y controlar varios espacios funciona en esta Mac.
2. **Video:** las capturas son demasiado lentas para el uso diario. La Tarea 4 usará el servidor de scrcpy
   (librerías @yume-chan + WebCodecs) como dice el plan. Requiere descargar `scrcpy-server` (≈90 KB)
   desde las publicaciones oficiales de scrcpy en GitHub; se pedirá permiso antes.
3. **Texto:** ASCII con `input text` o la inyección de scrcpy; acentos y ñ con teclas muertas
   (Alt derecha + E/N/U/I/`) o portapapeles de scrcpy como respaldo.
4. **Disco:** con 12 GB libres caben 1 o 2 espacios. Para más, conviene liberar espacio (tú decides qué).

## Limpieza
`espacio_prueba1` y `espacio_prueba2` se apagaron y se borraron con `avdmanager delete avd`.
Queda solo `Medium_Phone_API_37.0`. Disco libre después: 16 GB. La imagen de Android 35 se conserva para la Tarea 2 en adelante.

# Tarea 6: verificación real en la Mac (3 de diciembre de 2026)

**Abrir:** doble clic en `Abrir Espacios.command` (o `npm start` en esta carpeta).
**Dirección:** http://127.0.0.1:8787

| Comprobación | Resultado |
|---|---|
| Al abrir por primera vez hay 1 espacio | Sí: se creó «Espacio 1» (celular, Play Store, 2 núcleos, 2048 MB, 720x1600). |
| + crea otro | Sí: «Prueba Niño» (nombre con ñ) creado desde el diálogo. |
| Disco insuficiente | Con 7 GB libres, + muestra «Espacio en disco insuficiente…» y no deja AVD ni registro a medias. |
| Los datos sobreviven al reinicio | Sí: un archivo creado en «Prueba Niño» seguía ahí tras apagar y encender. |
| Solo uno cambia uno | Sí: Recientes en «Espacio 1» solo cambió ese Android. |
| Todos cambia los encendidos | Sí: Recientes se repitió en los dos encendidos. |
| Texto con acentos | Sí: «canción niño» llegó completo. |
| Eliminar: Cancelar | No borra nada. |
| Eliminar: aceptar con el espacio encendido | Lo apaga primero y borra solo ese AVD; el resto sigue igual. |
| Recargar la página | No duplica espacios; el video vuelve solo. |
| Reiniciar el servidor con emuladores encendidos | Los reconoce como «Encendido» y no lanza otro. |
| Medium_Phone | Sigue en `emulator -list-avds`, sin tocar. |

## Memoria (memoria libre del sistema, `memory_pressure`)
- 1 encendido: 50 % libre.
- 2 encendidos: 37 % libre (unos 3,6 GB entre los dos emuladores).
- 3 encendidos: **no medido**. Con unos 12 GB libres de disco solo cabe 1 espacio más,
  y el panel exige 8 GB libres para crear otro.

## Problemas encontrados y arreglados durante la verificación
1. scrcpy 3.3.3 se cae si se le pide «reiniciar video» antes de empezar a capturar
   (NullPointerException en `requestInvalidate`). Ahora solo se pide tras el primer fotograma.
2. Si la conexión de video se cortaba y se reabría, el navegador se quedaba en «Conectando pantalla…».
   Ahora el servidor avisa y el navegador se reconecta solo.
3. La reapertura tenía un tope total de 2 veces; ahora solo cuenta cortes seguidos y rápidos.
4. Escape no cerraba los diálogos si el foco había salido de ellos.

## Puntos sin cumplir u observaciones
- Disco: cada espacio crece rápido. «Prueba Niño» ocupó 5,3 GB tras dos arranques, de ellos 2,5 GB
  de «instantánea» de arranque rápido que el emulador guarda al apagar.
- Unos 20 s después de encender, la conexión de video se corta una vez y se reabre sola (ver el registro del servidor).

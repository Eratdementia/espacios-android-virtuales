# Diseño: audio de los espacios en el navegador

**Estado:** aprobado el 4 de diciembre de 2026. **Tamaño:** cambio pequeño.

## Para qué
Escuchar lo que suena en cada Android (videos, música, notificaciones) desde el panel, y elegir qué espacio suena cuando hay varios encendidos.

## Objetivos
- Botón 🔇/🔊 en cada tarjeta encendida. Empieza en 🔇: el navegador exige que el usuario lo pulse antes de reproducir.
- Cada espacio se activa o silencia por separado. Al cerrar la pestaña, deja de sonar.
- El audio llega con scrcpy (Android 15, códec Opus) por un canal propio del servidor, solo mientras alguien lo escucha, y el navegador lo decodifica con WebCodecs.

## Fuera de alcance
- Que el Mac suene directo por el emulador. Micrófono. Control de volumen propio (se usa el del Mac).

## Restricciones
- Misma protección de Origin y Host que el video.
- No cambia pantalla, toques, texto, colores ni tamaño.
- Si el emulador solo entrega audio arrancado sin `-no-audio` y eso activa su micrófono virtual, se avisa al usuario antes de seguir.
- Los espacios ya encendidos necesitan apagarse y encenderse una vez si cambia el arranque del emulador.

## Opciones consideradas
1. **Audio en el navegador (elegida):** control por tarjeta; se calla al cerrar la pestaña.
2. Audio directo del emulador por el Mac: más simple, pero mezcla todos los espacios y no se silencia uno desde el panel.

## Lo que queda al implementador
- Formato del canal de audio y cómo se reproduce (AudioDecoder + AudioContext).
- Qué hacer si el navegador no soporta Opus: el botón muestra que no hay audio disponible.

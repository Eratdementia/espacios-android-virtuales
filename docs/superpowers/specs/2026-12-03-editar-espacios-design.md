# Diseño: editar espacios (nombre, color y tamaño)

**Estado:** aprobado el 3 de diciembre de 2026. **Tamaño:** cambio pequeño.

## Para qué
Distinguir los espacios cuando hay varios a la vista: renombrarlos después de crearlos, darles un color y ajustar el tamaño de cada tarjeta con el mouse.

## Objetivos
- Icono de lápiz ✏️ junto al nombre: abre «Editar espacio» con **Nombre** y **Color**.
- 8 colores fijos: gris, azul, verde, ámbar, rojo, morado, rosa y turquesa. Se leen bien en modo claro y oscuro. El color pinta el borde y la franja superior de la tarjeta.
- Asa en la esquina inferior derecha: arrastrar cambia el ancho entre 200 y 900 px. La pantalla mantiene su proporción y los toques siguen cayendo en su sitio.
- Nombre, color y ancho se guardan en el servidor (`data/spaces.json`) y se conservan al recargar o reiniciar.

## Fuera de alcance
- Cambiar el tipo (celular/tablet) o el AVD de un espacio ya creado.
- Colores libres con selector.

## Restricciones
- Renombrar solo cambia la etiqueta: nunca toca el AVD, sus datos ni ningún comando. Mismas reglas que al crear (no vacío, 40 letras como máximo).
- El color solo acepta los 8 valores conocidos; el ancho se limita a 200–900 px.
- Se edita aunque el espacio esté encendido.
- Misma protección de Origin y Host que el resto de la API.

## Opciones consideradas
1. **Guardar en el servidor (elegida):** se conserva en cualquier navegador y tras reiniciar.
2. Guardar en el navegador (localStorage): más simple, pero se pierde en otro navegador o al borrar datos.
3. Botón de color aparte del lápiz: más clics; se descartó a favor de un solo diálogo.

## Lo que queda al implementador
- Guardar el ancho al soltar el asa, no en cada movimiento.
- Ancho por defecto: 288 px para celular y 480 px para tablet.
- Color por defecto: gris.

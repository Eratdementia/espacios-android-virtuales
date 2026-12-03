# Diseño: espacios Android reales en tu Mac, con botón +

**Estado:** aprobado el 3 de diciembre de 2026. **Tamaño:** proyecto pequeño.

## Para qué
Manejar tus correos y probar apps en Android separados, vistos juntos. Empiezas con 1 y agregas más cuando quieras.
Esto sustituye la simulación web del documento original.

## Tu equipo (revisado)
- MacBook Air M4, 16 GB de memoria, macOS 27.2.1.
- Unos 20 GB libres.
- Un teléfono virtual existente: Medium_Phone (Android 17, Play Store).

## Objetivos
- Empezar con 1 espacio; botón **+** para crear más, cada uno con sus cuentas y datos.
- Botón **Eliminar** en cada espacio, con confirmación que avisa que sus cuentas y datos se borran para siempre.
- Encender y apagar cada espacio.
- Modo "Solo uno" y modo "Todos al mismo tiempo" (toques, deslizamientos y texto).
- Abrir todo con un solo paso.

## Fuera de alcance
- Mini-apps simuladas, publicar en internet, y macros.
- Escribir tus contraseñas: eso lo haces tú.
- Tocar o borrar Medium_Phone y tus demás proyectos.

## Opciones consideradas
1. 4 creados y 2 encendidos: más fluido, pero el modo simultáneo llega solo a 2.
2. 4 encendidos: tu elección anterior; ahora se sustituye por espacios a demanda.
3. Un equipo con 4 correos: ligero, sin espacios separados.

**Cambio que pediste:** 1 espacio al inicio y botón + para más. Para tener + y Eliminar se programa
un panel web local propio; escrcpy solo, tal como lo investigué, no ofrece ese flujo comprobado.

## Diseño propuesto (decisiones mías, puedes cambiarlas)
- Android 15 ARM con Play Store, 2 GB de memoria y 2 núcleos por equipo, pantalla de resolución reducida.
- Al pulsar + eliges nombre y tipo: Celular o Tablet.
- Emulador oficial de Android y un panel web local que muestra las pantallas y envía toques y texto
  (reutilizando componentes de scrcpy cuando se pueda).
- Sin tope fijo al crear; antes de crear o encender se avisa si falta disco o memoria.
- Proyecto y arranque en ~/Proyectos/espacios-android-virtuales.

## Riesgos y cómo se resuelven
- **Control simultáneo:** se prueba primero con 2 equipos antes de construir el resto.
- **Escritura:** acentos y ñ pueden fallar al replicarse; se prueban.
- **Disco:** cada espacio puede usar de 4 a 8 GB (estimación). Para pasar de 1 o 2, conviene llegar a 40 GB libres. Tú decides qué borrar.
- **Memoria:** con 16 GB calculo 3 o 4 encendidos como máximo cómodo. Puedes crear más y dejarlos apagados.
- **Apps:** algunas (bancos, por ejemplo) pueden rechazar un emulador.
- **Correo:** en modo simultáneo, "Enviar" envía desde todos los encendidos. El modo inicial será "Solo uno".

## Se considera terminado cuando
- Al abrir por primera vez hay 1 espacio; + crea otro.
- Eliminar pide confirmación; cancelar no borra nada, aceptar borra solo ese espacio.
- Cada uno conserva sus datos después de reiniciar.
- En "Solo uno" cambia un equipo; en "Todos" cambian los encendidos.
- Medium_Phone sigue intacto.

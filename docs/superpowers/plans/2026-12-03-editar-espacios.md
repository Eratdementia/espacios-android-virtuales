# Editar espacios: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Renombrar, colorear y redimensionar con el mouse cada tarjeta de espacio, guardando todo en el servidor.

**Architecture:** `Space` gana `color` y `width` opcionales, que se persisten en `data/spaces.json`. Una ruta `PATCH /api/spaces/:id` llama a `updateSpace` del gestor, que valida y avisa por WebSocket. En la interfaz, un lápiz abre `EditSpaceDialog`, y un asa en la tarjeta cambia el ancho y lo guarda al soltar.

**Tech Stack:** Node + TypeScript, React 19, Tailwind 4, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-03-editar-espacios-design.md`

## Global Constraints
- Colores válidos (`SpaceColor`): `gris`, `azul`, `verde`, `ambar`, `rojo`, `morado`, `rosa`, `turquesa`. Por defecto: `gris`.
- Ancho: de 200 a 900 px. Por defecto: 288 (celular) y 480 (tablet).
- Nombre: igual que al crear: se recorta, no puede quedar vacío y tiene 40 caracteres como máximo.
- Renombrar nunca ejecuta comandos ni toca el AVD. Se puede editar con el espacio encendido.
- Textos de la interfaz en español. Se mantiene la protección de Origin y Host.

## Review Focus
1. Un nombre con acentos y símbolos (`Niño & "x" $(rm)`) se guarda tal cual y no llega a ningún comando.
2. Un color desconocido o un ancho fuera de rango (`9999`, `-5`, `NaN`) se rechaza o se ajusta al límite; nunca rompe el registro.
3. Editar un espacio encendido no lo apaga ni cambia su `status` ni su `serial`.
4. Un registro antiguo sin `color` ni `width` sigue cargando, con los valores por defecto.
5. Cancelar el diálogo de edición no llama a la API.

---

### Task 1: Servidor: guardar y editar

**Files:**
- Modify: `shared/types.ts`, `server/store.ts`, `server/spaces.ts`, `server/http.ts`
- Test: `tests/store.test.ts`, `tests/spaces.test.ts`, `tests/http.test.ts`

**Interfaces:**
- Produces:
  - `SPACE_COLORS: readonly SpaceColor[]` y `type SpaceColor` en `shared/types.ts`.
  - `Space.color?: SpaceColor` y `Space.width?: number`.
  - `WIDTH_MIN = 200`, `WIDTH_MAX = 900` en `shared/types.ts`.
  - `updateSpace(id: string, patch: { name?: string; color?: SpaceColor; width?: number }): Promise<Space>` en el gestor.
  - `PATCH /api/spaces/:id` con un cuerpo JSON de esa forma, que responde 200 con el `Space`, o 400 con `{ error }`.

- [ ] **Step 1: Escribir las pruebas que fallan**
  - `store.test.ts`, «guardar y leer conserva color y ancho»: se guarda `{color: "azul", width: 350}` y se lee igual.
  - `store.test.ts`, «registro antiguo sin color ni ancho carga»: los dos quedan `undefined`.
  - `spaces.test.ts`, «updateSpace cambia nombre, color y ancho sin comandos»: el número de llamadas a `exec` no cambia, y `loadSpaces(file)` devuelve el nombre `'Niño & "x" $(rm)'`, `color: "rojo"` y `width: 400`.
  - `spaces.test.ts`, «updateSpace rechaza nombre vacío y color desconocido»: las dos llamadas lanzan error y el registro no cambia.
  - `spaces.test.ts`, «updateSpace limita el ancho»: `9999` da `900`, `-5` da `200` y `NaN` lanza error.
  - `spaces.test.ts`, «editar un espacio encendido no cambia status ni serial»: se enciende, se actualiza el nombre y sigue `status: "encendido"` con el mismo `serial`.
  - `http.test.ts`, «PATCH edita; Origin ajeno da 403»: con Origin propio da 200 y el gestor recibe el patch; con `http://evil.com` da 403 y el gestor no se llama.

- [ ] **Step 2: Correr y ver que fallan**
  Run: `npx vitest run tests/store.test.ts tests/spaces.test.ts tests/http.test.ts`
  Expected: FAIL. `updateSpace` no existe, la ruta PATCH da 404 y no se guarda el color.

- [ ] **Step 3: Implementar**
  - `saveSpaces` y `loadSpaces` guardan y leen `color` y `width`, y descartan los valores inválidos al leer.
  - `updateSpace` valida: el nombre con la misma regla que `createSpace` (sacar `NAME_MAX` y el mensaje a una función común), el color contra `SPACE_COLORS` y el ancho finito y limitado a `[WIDTH_MIN, WIDTH_MAX]`. Después hace `persist()` y `changed()`.
  - Añadir la ruta `PATCH` en `http.ts`, junto a `DELETE`.

- [ ] **Step 4: Correr toda la suite**
  Run: `npx vitest run && npx tsc -b`
  Expected: todo PASS, sin errores de tipos.

- [ ] **Step 5: Commit**
  `git commit -m "Editar espacios: nombre, color y ancho en el servidor"`

### Task 2: Interfaz: lápiz, color y asa

**Files:**
- Create: `src/components/EditSpaceDialog.tsx`, `src/colors.ts`
- Modify: `src/api.ts`, `src/App.tsx`, `src/components/SpaceCard.tsx`
- Test: `tests/ui.test.tsx`

**Interfaces:**
- Consumes: `Space.color`, `Space.width`, `SPACE_COLORS`, `WIDTH_MIN` y `WIDTH_MAX` (Task 1); `PATCH /api/spaces/:id`.
- Produces:
  - `Api.updateSpace(id, patch): Promise<Space>`.
  - `COLOR_STYLES: Record<SpaceColor, { label: string; border: string; band: string }>` en `src/colors.ts`. Las clases de Tailwind se escriben enteras, sin construirlas con plantillas. Las etiquetas son Gris, Azul, Verde, Ámbar, Rojo, Morado, Rosa y Turquesa.

- [ ] **Step 1: Escribir las pruebas que fallan**
  - «el lápiz abre Editar espacio con el nombre actual»: el botón `Editar «Espacio 1»` abre un diálogo con `Nombre` = `Espacio 1` y 8 opciones de color (radios con su etiqueta); Gris está marcado.
  - «guardar llama a updateSpace con nombre y color»: se cambia el nombre a `Correo` y se elige Azul; al pulsar `Guardar`, `updateSpace("a", { name: "Correo", color: "azul" })` se llama una vez.
  - «Cancelar no llama a la API».
  - «la tarjeta usa el ancho guardado»: `width: 350` da `style.width === "350px"`; sin ancho, el celular usa `288px`.
  - «el asa ajusta el ancho y guarda al soltar»: el asa (`aria-label="Cambiar tamaño"`) admite pointerdown en x=0, pointermove a x=100 y pointerup. `updateSpace` se llama una vez, con `{ width: 388 }`.

- [ ] **Step 2: Correr y ver que fallan**
  Run: `npx vitest run tests/ui.test.tsx`
  Expected: FAIL, porque no existen el botón Editar ni el asa.

- [ ] **Step 3: Implementar**
  - **Tarjeta:** el lápiz ✏️ va junto al nombre. La tarjeta toma `style={{ width }}` y quita las clases fijas `w-72` y `w-[30rem]`. El borde y una franja superior de 6 px salen de `COLOR_STYLES`.
  - **Asa:** está en la esquina inferior derecha. Durante el arrastre solo cambia un estado local y llama a `updateSpace` una vez, al soltar. La pantalla ya usa `w-full`, así que mantiene la proporción.
  - **Diálogo:** `EditSpaceDialog` sigue el patrón de `AddSpaceDialog`: Escape global, «Guardando…» y el error del servidor visible.
  - **Datos:** `App` actualiza la lista con la respuesta.

- [ ] **Step 4: Verificar**
  Run: `npx vitest run && npx tsc -b && npx oxlint && npm run build`
  Expected: todo PASS y build OK.
  Luego, en el navegador sobre `http://127.0.0.1:8787`, comprobar en un espacio encendido:
  - renombrar y colorear;
  - arrastrar el asa, con el video y los toques funcionando;
  - recargar y ver que se conservan.

- [ ] **Step 5: Commit**
  `git commit -m "Editar espacios: lápiz, colores y tamaño con el mouse"`

# Instalar Espacios Android en Windows

Panel local para crear, encender y usar varios Android virtuales desde el navegador.
Funciona en una laptop Windows 10/11 Intel o AMD de 64 bits. Se recomiendan 16 GB de RAM y unos 20 GB libres en disco.

## Forma rápida (recomendada)

1. Baja el proyecto: en GitHub, botón **Code → Download ZIP**, y descomprímelo por ejemplo en `Documentos`.
   Si tienes Git, también puedes clonarlo.
2. Haz doble clic en **`Instalar Espacios.bat`**.
   - Avisa que descargará varios GB y espera a que pulses Enter.
   - Comprueba la virtualización. Si no está activa, explica cómo activarla y se detiene.
   - Instala lo que falte: Node.js LTS y Java 21 (con `winget`), las command-line tools de Android,
     `platform-tools`, `emulator` y la imagen `system-images;android-35;google_apis_playstore;x86_64`.
   - Acepta las licencias del SDK de Android, hace `npm install` y `npm run build`.
   - Crea el acceso directo **Espacios Android** en el escritorio.
3. Haz doble clic en **Espacios Android** (o en `Abrir Espacios.bat`). Se abre `http://127.0.0.1:8787`.

Puedes repetir el instalador cuando quieras: lo que ya está instalado se salta.
Si Windows muestra «Windows protegió su PC», pulsa **Más información → Ejecutar de todas formas**
(los scripts no están firmados).

## Forma manual

1. **Virtualización.**
   - En la BIOS/UEFI debe estar encendida: se llama «SVM» en AMD o «Intel VT-x».
   - En Windows: Inicio → «Activar o desactivar las características de Windows» → marca
     **Plataforma de hipervisor de Windows** (y **Plataforma de máquina virtual**) → Aceptar → reinicia.
   - Para comprobarlo: `"%LOCALAPPDATA%\Android\Sdk\emulator\emulator.exe" -accel-check` debe decir que WHPX es usable.
2. **Node.js LTS:** `winget install -e --id OpenJS.NodeJS.LTS` (o desde nodejs.org).
3. **SDK de Android.** Elige una de estas dos opciones:
   - **Android Studio** (trae Java y el SDK Manager). En *SDK Manager → SDK Tools* marca
     «Android SDK Command-line Tools (latest)», «Android Emulator» y «Android SDK Platform-Tools».
   - **Solo las command-line tools:** descarga el ZIP de Windows desde developer.android.com/studio
     (sección «Command line tools only») y descomprímelo para que quede
     `%LOCALAPPDATA%\Android\Sdk\cmdline-tools\latest\bin\sdkmanager.bat`. Necesitas Java 17 o más
     (`winget install -e --id Microsoft.OpenJDK.21`).
4. **Imagen de Android 15 con Play Store** (en PowerShell; las comillas internas son necesarias porque los `.bat` del SDK parten en `;`):
   ```powershell
   $sdkm = "$env:LOCALAPPDATA\Android\Sdk\cmdline-tools\latest\bin\sdkmanager.bat"
   & $sdkm --licenses
   & $sdkm platform-tools emulator '"system-images;android-35;google_apis_playstore;x86_64"'
   ```
5. **El panel**, en la carpeta del proyecto:
   ```powershell
   npm install
   npm start
   ```
   Luego abre `http://127.0.0.1:8787`.

Si el SDK no está en `%LOCALAPPDATA%\Android\Sdk`, define la variable de entorno `ANDROID_HOME` con su ruta.

## Guardar los espacios en otro disco (por ejemplo D:)

Cada espacio ocupa de 4 a 8 GB. Por defecto se guardan en `C:\Users\<tú>\.android\avd`.
Para que el panel los guarde en otra carpeta, define la variable de usuario `ESPACIOS_AVD_HOME`:

```powershell
[Environment]::SetEnvironmentVariable("ESPACIOS_AVD_HOME", "D:\EspaciosAndroid\avd", "User")
```

Luego cierra el panel y vuelve a abrirlo. Al arrancar, la consola dice `Carpeta de los espacios: …`.

- Solo afecta a este panel. Android Studio y los demás AVD siguen en `C:` como siempre.
- Los espacios que ya existían en la carpeta anterior no se mueven solos. Para mover uno, por ejemplo `espacio_1`, con el panel cerrado y el espacio apagado:
  1. Mueve la carpeta `espacio_1.avd` a la carpeta nueva.
  2. Mueve también `espacio_1.ini`.
  3. En `espacio_1.ini`, cambia la línea `path=` por la ruta nueva, por ejemplo `path=D:\EspaciosAndroid\avd\espacio_1.avd`.
- La imagen de Android (unos 2 GB, compartida por todos) sigue en el SDK, en `C:`.

## Qué esperar

- La primera vez se crea «Espacio 1». Al encenderlo, Android tarda unos 30 a 60 s en arrancar.
- Unos 20 s después de encender, el video se corta una vez y se reabre solo. Si en ese momento sale
  «La pantalla aún no está lista», vuelve a tocar.
- Cada espacio usa unos 2,7 GB de RAM encendido y crece de 4 a 8 GB en disco.
  Con 16 GB de RAM, lo realista es tener 2 o 3 encendidos a la vez.
- Los espacios creados en una Mac no sirven en Windows (son arm64): se crean de nuevo desde el panel.
- El panel solo maneja AVD llamados `espacio_<número>`. Cualquier otro AVD que tengas no se toca.

## Problemas frecuentes

| Síntoma | Qué hacer |
|---|---|
| El instalador dice que la aceleración no está activa | Sigue el paso 1 de la forma manual y reinicia. |
| «No encuentro Node.js» | Cierra la ventana y vuelve a abrir el `.bat`; si sigue, reinstala Node. |
| Un espacio no se apaga | Ciérralo en el Administrador de tareas (`qemu-system-x86_64`). |
| El puerto 8787 está ocupado | Cierra la otra ventana del panel, o arranca con `$env:PORT=8788; npm start`. |

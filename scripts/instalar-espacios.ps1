# Instala lo necesario para Espacios Android en Windows (lo llama "Instalar Espacios.bat").
# Se puede repetir sin romper nada: lo que ya está instalado se salta.
param([switch]$SinPreguntas)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"   # Invoke-WebRequest descarga mucho más rápido sin barra
$repo = Split-Path $PSScriptRoot -Parent
Set-Location $repo
$IMAGE = "system-images;android-35;google_apis_playstore;x86_64"

function Paso($t)  { Write-Host ""; Write-Host "== $t ==" -ForegroundColor Cyan }
function Ok($t)    { Write-Host "  OK: $t" -ForegroundColor Green }
function Hecho($t) { Write-Host "  Instalado: $t" -ForegroundColor Green }
function Falla($t) {
  Write-Host ""
  Write-Host $t -ForegroundColor Red
  exit 1
}
function Refrescar-Path {
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}
function Winget-Instalar($id, $nombre) {
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    Falla "Falta winget (Instalador de aplicaciones de Microsoft). Instálalo desde Microsoft Store o instala $nombre a mano y vuelve a abrir este instalador."
  }
  Write-Host "  Instalando $nombre con winget..."
  winget install -e --id $id --accept-source-agreements --accept-package-agreements --silent
  if ($LASTEXITCODE -ne 0) { Falla "No se pudo instalar $nombre (winget terminó con código $LASTEXITCODE)." }
  Refrescar-Path
  Hecho $nombre
}

Write-Host "Instalador de Espacios Android" -ForegroundColor Cyan
Write-Host "Si falta algo, se descargará: Node.js, Java, las herramientas de Android y la imagen de Android 15."
Write-Host "Puede ocupar entre 5 y 10 GB de descarga y disco. Lo que ya esté instalado se salta."
if (-not $SinPreguntas) {
  Read-Host "Pulsa Enter para continuar o cierra esta ventana para cancelar" | Out-Null
}

# 1. Virtualización ---------------------------------------------------------------
Paso "Virtualización"
$cs = Get-CimInstance Win32_ComputerSystem
if (-not $cs.HypervisorPresent) {
  $fw = (Get-CimInstance Win32_Processor | Select-Object -First 1).VirtualizationFirmwareEnabled
  Write-Host "La aceleración para Android no está activa. Para activarla:" -ForegroundColor Yellow
  if ($fw -eq $false) {
    Write-Host "  0. La virtualización está apagada en la BIOS/UEFI. Enciéndela (se llama 'SVM' en AMD o 'Intel VT-x')."
    Write-Host "     Cómo entrar a la BIOS depende de la marca de la laptop (suele ser F2, F10 o Supr al encender)."
  }
  Write-Host "  1. Pulsa Inicio, escribe 'Activar o desactivar las características de Windows' y ábrelo."
  Write-Host "  2. Marca 'Plataforma de hipervisor de Windows' (y 'Plataforma de máquina virtual')."
  Write-Host "  3. Pulsa Aceptar y reinicia la computadora."
  Write-Host "  4. Vuelve a abrir 'Instalar Espacios.bat'."
  exit 1
}
Ok "hipervisor de Windows activo"

# 2. Espacio en disco ---------------------------------------------------------------
Paso "Disco"
$libre = (Get-PSDrive ($env:USERPROFILE.Substring(0, 1))).Free / 1GB
if ($libre -lt 15) { Falla ("Hay {0:N1} GB libres. Se necesitan al menos 15 GB. Libera espacio y vuelve a intentarlo." -f $libre) }
Ok ("{0:N1} GB libres" -f $libre)

# 3. Node.js ------------------------------------------------------------------------
Paso "Node.js"
$nodeOk = $false
if (Get-Command node -ErrorAction SilentlyContinue) {
  $v = (node -v).TrimStart("v")
  if ([int]($v.Split(".")[0]) -ge 22) { $nodeOk = $true; Ok "Node $v" }
}
if (-not $nodeOk) { Winget-Instalar "OpenJS.NodeJS.LTS" "Node.js LTS" }
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Falla "Node.js se instaló pero esta ventana no lo encuentra. Ciérrala y vuelve a abrir 'Instalar Espacios.bat'." }

# 4. Java (lo necesitan sdkmanager y avdmanager) ------------------------------------
Paso "Java"
function Java-Version {
  if (-not (Get-Command java -ErrorAction SilentlyContinue)) { return 0 }
  $l = (cmd /c "java -version 2>&1" | Select-Object -First 1)
  if ($l -match '"(\d+)') { return [int]$Matches[1] } else { return 0 }
}
$studioJbr = Join-Path $env:ProgramFiles "Android\Android Studio\jbr"
if ($env:JAVA_HOME -and (Test-Path (Join-Path $env:JAVA_HOME "bin\java.exe"))) {
  $env:Path = (Join-Path $env:JAVA_HOME "bin") + ";" + $env:Path
} elseif ((Java-Version) -lt 17 -and (Test-Path (Join-Path $studioJbr "bin\java.exe"))) {
  $env:JAVA_HOME = $studioJbr
  $env:Path = (Join-Path $studioJbr "bin") + ";" + $env:Path
}
if ((Java-Version) -lt 17) { Winget-Instalar "Microsoft.OpenJDK.21" "Java 21 (Microsoft OpenJDK)" }
if ((Java-Version) -lt 17) { Falla "Java se instaló pero esta ventana no lo encuentra. Ciérrala y vuelve a abrir 'Instalar Espacios.bat'." }
Ok "Java $(Java-Version)"

# 5. Herramientas de Android --------------------------------------------------------
Paso "Herramientas de Android (SDK)"
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA "Android\Sdk" }
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk
$latest = Join-Path $sdk "cmdline-tools\latest"
$sdkmanager = Join-Path $latest "bin\sdkmanager.bat"
if (Test-Path $sdkmanager) {
  Ok "command-line tools en $latest"
} else {
  Write-Host "  Buscando la versión más reciente de las command-line tools..."
  $xml = (Invoke-WebRequest "https://dl.google.com/android/repository/repository2-3.xml" -UseBasicParsing).Content
  $num = [regex]::Matches($xml, 'commandlinetools-win-(\d+)_latest\.zip') | ForEach-Object { [long]$_.Groups[1].Value } | Sort-Object | Select-Object -Last 1
  if (-not $num) { Falla "No se encontró la descarga de las command-line tools de Android." }
  $zipName = "commandlinetools-win-${num}_latest.zip"
  $tmp = Join-Path $env:TEMP "espacios-cmdline-$num"
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
  New-Item -ItemType Directory -Force $tmp | Out-Null
  $zip = Join-Path $tmp $zipName
  Write-Host "  Descargando $zipName (unos 150 MB)..."
  Invoke-WebRequest "https://dl.google.com/android/repository/$zipName" -OutFile $zip -UseBasicParsing
  Expand-Archive $zip -DestinationPath (Join-Path $tmp "x") -Force
  New-Item -ItemType Directory -Force (Split-Path $latest) | Out-Null
  Move-Item (Join-Path $tmp "x\cmdline-tools") $latest
  Remove-Item $tmp -Recurse -Force
  Hecho "command-line tools en $latest"
}

function Sdk($argList) {
  # Los .bat del SDK parten los argumentos en ';': el paquete se pasa con comillas incluidas.
  & $sdkmanager "--sdk_root=$sdk" @argList
  if ($LASTEXITCODE -ne 0) { Falla "sdkmanager falló ($($argList -join ' '))." }
}

$faltan = @()
if (-not (Test-Path (Join-Path $sdk "platform-tools\adb.exe")))       { $faltan += "platform-tools" }
if (-not (Test-Path (Join-Path $sdk "emulator\emulator.exe")))         { $faltan += "emulator" }
if (-not (Test-Path (Join-Path $sdk "system-images\android-35\google_apis_playstore\x86_64\system.img"))) { $faltan += "`"$IMAGE`"" }
if ($faltan.Count -eq 0) {
  Ok "platform-tools, emulator e imagen de Android 15 con Play Store"
} else {
  Write-Host "  Aceptando las licencias del SDK de Android..."
  ("y`n" * 30) | & $sdkmanager "--sdk_root=$sdk" --licenses | Out-Null
  Write-Host "  Instalando $($faltan -join ', ') (la imagen de Android pesa unos 2 GB)..."
  Sdk $faltan
  Hecho ($faltan -join ", ")
}

Paso "Aceleración del emulador"
& (Join-Path $sdk "emulator\emulator.exe") -accel-check
if ($LASTEXITCODE -ne 0) {
  Write-Host "  El emulador dice que la aceleración no está lista. Revisa los pasos de virtualización en docs\instalar-windows.md." -ForegroundColor Yellow
}

# 6. El panel -----------------------------------------------------------------------
Paso "Panel (npm install y compilación)"
npm install
if ($LASTEXITCODE -ne 0) { Falla "npm install falló." }
npm run build
if ($LASTEXITCODE -ne 0) { Falla "La compilación falló." }
Ok "panel compilado"

# 7. Acceso directo -----------------------------------------------------------------
Paso "Acceso directo en el escritorio"
$lnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "Espacios Android.lnk"
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnk)
$s.TargetPath = Join-Path $repo "Abrir Espacios.bat"
$s.WorkingDirectory = $repo
$s.Description = "Abre el panel de Espacios Android"
$s.Save()
Ok $lnk

Write-Host ""
Write-Host "Listo. Haz doble clic en 'Espacios Android' en el escritorio para abrir el panel." -ForegroundColor Green

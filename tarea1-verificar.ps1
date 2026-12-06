# Tarea 1 - Revision SOLO LECTURA. No instala ni cambia nada.
$ErrorActionPreference = "SilentlyContinue"
Write-Host "== Espacio libre en C: =="
$d = Get-PSDrive C; "{0:N1} GB libres" -f ($d.Free/1GB)
Write-Host "== Windows =="
(Get-CimInstance Win32_OperatingSystem) | Select-Object Caption, Version | Format-List
Write-Host "== Virtualizacion en firmware =="
(Get-CimInstance Win32_Processor).VirtualizationFirmwareEnabled
Write-Host "== Plataforma de hipervisor de Windows (WHPX) =="
Get-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform | Select-Object FeatureName, State
Write-Host "== Herramientas =="
foreach ($c in "node","npm","git","java") { $v = & $c --version 2>&1 | Select-Object -First 1; "$c : $v" }
Write-Host "== SDK de Android =="
$sdk = Join-Path $env:LOCALAPPDATA "Android\Sdk"
"SDK: $sdk  existe: $(Test-Path $sdk)"
foreach ($p in "emulator\emulator.exe","platform-tools\adb.exe","cmdline-tools\latest\bin\sdkmanager.bat") {
  "$p : $(Test-Path (Join-Path $sdk $p))"
}
Write-Host "== AVD existentes =="
$avd = Join-Path $env:USERPROFILE ".android\avd"
if (Test-Path $avd) { Get-ChildItem $avd -Filter *.ini | Select-Object -ExpandProperty Name } else { "ninguno" }
Write-Host "== Gemini CLI =="
(Get-Command gemini -ErrorAction SilentlyContinue).Source

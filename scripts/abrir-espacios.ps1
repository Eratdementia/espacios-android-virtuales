# Abre el panel de Espacios Android (lo llama "Abrir Espacios.bat").
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)
$url = "http://127.0.0.1:8787"

function Test-Panel {
  try { Invoke-WebRequest "$url/api/spaces" -UseBasicParsing -TimeoutSec 2 | Out-Null; return $true } catch { return $false }
}

if (Test-Panel) {
  Write-Host "Espacios ya está abierto."
  Start-Process $url
  exit 0
}

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Write-Host "No encuentro Node.js. Haz doble clic primero en 'Instalar Espacios.bat'." -ForegroundColor Red
  exit 1
}

if (-not (Test-Path "node_modules")) { npm install }

# En segundo plano: abre el navegador en cuanto el panel responda (hasta 3 minutos).
Start-Job -ArgumentList $url -ScriptBlock {
  param($u)
  for ($i = 0; $i -lt 180; $i++) {
    try { Invoke-WebRequest "$u/api/spaces" -UseBasicParsing -TimeoutSec 2 | Out-Null; Start-Process $u; return } catch { Start-Sleep 1 }
  }
} | Out-Null

Write-Host "Abriendo Espacios Android en $url"
Write-Host "Cierra esta ventana para detener el panel; los Android encendidos siguen encendidos."
npm start

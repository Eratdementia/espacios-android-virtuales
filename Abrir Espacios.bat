@echo off
rem Abre el panel de Espacios Android. Doble clic en el Explorador de archivos.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\abrir-espacios.ps1"
pause

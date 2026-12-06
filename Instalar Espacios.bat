@echo off
rem Instala lo necesario para Espacios Android. Doble clic en el Explorador de archivos.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\instalar-espacios.ps1" %*
pause

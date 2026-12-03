#!/bin/zsh
# Abre el panel de Espacios Android. Doble clic en Finder.
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
URL="http://127.0.0.1:8787"
if curl -s -o /dev/null "$URL/api/spaces"; then
  echo "Espacios ya está abierto."
  open "$URL"
  exit 0
fi
[ -d node_modules ] || npm install
( for i in $(seq 1 180); do curl -s -o /dev/null "$URL/api/spaces" && { open "$URL"; exit 0; }; sleep 1; done
  echo "El panel no arrancó en 3 minutos. Revisa los mensajes de arriba." ) &
echo "Abriendo Espacios Android en $URL (cierra esta ventana para detener el panel; los Android encendidos siguen encendidos)."
npm start

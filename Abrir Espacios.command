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
( until curl -s -o /dev/null "$URL/api/spaces"; do sleep 1; done; open "$URL" ) &
echo "Abriendo Espacios Android en $URL (cierra esta ventana para detener el panel; los Android encendidos siguen encendidos)."
npm start

#!/usr/bin/env bash
#
# Setup-/Deployment-Skript für den Wochenbericht-Server.
# Installiert bei Bedarf Docker, holt den Code, baut das Image und startet
# die App als Docker-Container auf dem angegebenen Port (Standard: 4000).
#
# Nutzung:
#   ./setup.sh [Zielverzeichnis] [Port]
#
# Beispiele:
#   ./setup.sh                              # /opt/wochenbericht, Port 4000
#   ./setup.sh /srv/wochenbericht            # eigenes Zielverzeichnis, Port 4000
#   ./setup.sh /srv/wochenbericht 8080       # eigenes Verzeichnis + Port
#
# Umgebungsvariablen (optional):
#   REPO_URL   Git-Remote (Standard: git@github.com:mpue/wochenbericht.git)

set -euo pipefail

REPO_URL="${REPO_URL:-git@github.com:mpue/wochenbericht.git}"
INSTALL_DIR="${1:-/opt/wochenbericht}"
APP_PORT="${2:-4000}"

log() { printf '\n\033[1;34m==>\033[0m %s\n' "$1"; }
err() { printf '\n\033[1;31mFehler:\033[0m %s\n' "$1" >&2; }

require_root_for() {
  if [ "$(id -u)" -ne 0 ]; then
    echo "sudo"
  else
    echo ""
  fi
}
SUDO="$(require_root_for)"

# --- 1. Voraussetzungen prüfen / installieren ---------------------------------

install_git() {
  if command -v git >/dev/null 2>&1; then return; fi
  log "Installiere git..."
  if command -v apt-get >/dev/null 2>&1; then
    $SUDO apt-get update -y && $SUDO apt-get install -y git
  elif command -v dnf >/dev/null 2>&1; then
    $SUDO dnf install -y git
  elif command -v yum >/dev/null 2>&1; then
    $SUDO yum install -y git
  else
    err "Kein unterstützter Paketmanager gefunden. Bitte git manuell installieren."
    exit 1
  fi
}

install_docker() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    return
  fi
  log "Installiere Docker (offizielles Installationsskript get.docker.com)..."
  curl -fsSL https://get.docker.com | $SUDO sh
  $SUDO systemctl enable --now docker 2>/dev/null || true

  if ! docker compose version >/dev/null 2>&1; then
    err "Docker Compose Plugin fehlt nach der Installation. Bitte manuell prüfen (docker compose version)."
    exit 1
  fi

  if [ -n "$SUDO" ] && [ -n "${SUDO_USER:-}" ]; then
    $SUDO usermod -aG docker "$SUDO_USER" || true
    log "Benutzer '$SUDO_USER' wurde der Gruppe 'docker' hinzugefügt. Für gruppenlosen Zugriff neu einloggen."
  fi
}

log "Prüfe Voraussetzungen..."
install_git
install_docker

# --- 2. Code holen / aktualisieren ---------------------------------------------

if [ -d "$INSTALL_DIR/.git" ]; then
  log "Repo bereits vorhanden in $INSTALL_DIR – aktualisiere..."
  git -C "$INSTALL_DIR" fetch --all --prune
  git -C "$INSTALL_DIR" reset --hard origin/main
else
  log "Klone Repo nach $INSTALL_DIR..."
  $SUDO mkdir -p "$(dirname "$INSTALL_DIR")"
  git clone "$REPO_URL" "$INSTALL_DIR"
fi

cd "$INSTALL_DIR"

# --- 3. Port konfigurieren ------------------------------------------------------

log "Konfiguriere Port $APP_PORT..."
cat > .env <<EOF
HOST_PORT=${APP_PORT}
EOF

# --- 4. Build & Start -----------------------------------------------------------

log "Baue Docker-Image und starte Container..."
docker compose up -d --build

# --- 5. Health-Check --------------------------------------------------------------

log "Warte auf Anwendung auf Port ${APP_PORT}..."
ATTEMPTS=30
until curl -fsS "http://localhost:${APP_PORT}/api/sheets" >/dev/null 2>&1; do
  ATTEMPTS=$((ATTEMPTS - 1))
  if [ "$ATTEMPTS" -le 0 ]; then
    err "Anwendung antwortet nach 30 Versuchen nicht. Logs prüfen mit: docker compose -f $INSTALL_DIR/docker-compose.yml logs -f"
    exit 1
  fi
  sleep 2
done

log "Deployment abgeschlossen!"
echo
echo "  Wochenbericht läuft unter: http://$(hostname -I 2>/dev/null | awk '{print $1}' || echo localhost):${APP_PORT}"
echo "  Verzeichnis:               ${INSTALL_DIR}"
echo "  Logs:                      docker compose -f ${INSTALL_DIR}/docker-compose.yml logs -f"
echo "  Stoppen:                   docker compose -f ${INSTALL_DIR}/docker-compose.yml down"
echo "  Daten liegen persistent in: ${INSTALL_DIR}/data"
echo

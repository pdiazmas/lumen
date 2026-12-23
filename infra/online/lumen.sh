#!/usr/bin/env bash
# Órdenes del servidor alojado. instalar.sh lo enlaza en /usr/local/sbin/lumen.
#
#   lumen desplegar     construye lo que hay en /opt/lumen y lo pone en marcha
#   lumen actualizar    si la rama tiene cambios, los trae y despliega (cada 5 minutos)
#   lumen copia         copia cifrada de las bases; borra las de más de 14 días (cada noche)
#   lumen comprobar     restaura la última copia en bases temporales y la compara
#   lumen compose ...   cualquier orden de docker compose (logs, ps...)
set -euo pipefail

app=/opt/lumen
config=/etc/lumen/lumen.env
backups=/var/backups/lumen
cd "$app"

compose() {
  docker compose --env-file "$config" -f docker-compose.yml -f infra/online/compose.yml "$@"
}

# Si la versión nueva no responde, vuelve la imagen anterior. Las migraciones ya aplicadas se quedan.
desplegar() {
  local previous
  previous="$(docker image inspect --format '{{.Id}}' lumen-server 2>/dev/null || true)"
  compose --profile backup build
  if ! compose up -d --remove-orphans --wait --wait-timeout 300; then
    compose logs --tail 50 server >&2
    if [[ -n "$previous" ]]; then
      docker tag "$previous" lumen-server
      compose up -d --no-build --wait --wait-timeout 300
    fi
    return 1
  fi
  docker image prune -f >/dev/null
  docker builder prune -f --filter until=168h >/dev/null
}

actualizar() {
  local branch deployed
  branch="$(sed -n 's/^LUMEN_BRANCH=//p' "$config")"
  git fetch -q origin "$branch"
  deployed="$(git rev-parse HEAD)"
  [[ "$deployed" == "$(git rev-parse FETCH_HEAD)" ]] && return 0
  git checkout -q --detach FETCH_HEAD
  desplegar
}

case "${1:-}" in
  desplegar) desplegar ;;
  actualizar) actualizar ;;
  copia)
    compose run --rm backup copia
    find "$backups" -mindepth 1 -maxdepth 1 -type d -name '20??-??-??' -mtime +14 -exec rm -r {} +
    ;;
  comprobar) compose run --rm backup comprobar ;;
  compose) compose "${@:2}" ;;
  *) sed -n '2,10s/^# \{0,1\}//p' "$0" >&2; exit 2 ;;
esac

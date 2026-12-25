#!/usr/bin/env bash
# Órdenes del servidor alojado. instalar.sh lo enlaza en /usr/local/sbin/lumen.
#
#   lumen desplegar     construye lo que hay en /opt/lumen y lo pone en marcha
#   lumen actualizar    si la rama tiene cambios, los trae y despliega (cada 5 minutos)
#   lumen copia         copia cifrada de las bases; borra las de más de 14 días (cada noche)
#   lumen comprobar     restaura la última copia en bases temporales y la compara
#   lumen restaurar DÍA vuelve a la copia de AAAA-MM-DD; para el servidor mientras tanto
#   lumen repetir-bajas borra otra vez las cuentas borradas después de esa copia
#   lumen terminar      borra lo que había antes de restaurar
#   lumen volver        deja en marcha la versión anterior hasta el siguiente cambio de la rama
#   lumen estado        versión, copias, bases apartadas y disco libre
#   lumen compose ...   cualquier orden de docker compose (logs, ps...)
set -euo pipefail

app=/opt/lumen
config=/etc/lumen/lumen.env
backups=/var/backups/lumen
state=/etc/lumen
cd "$app"

# El servidor dice qué commit es: el que se está desplegando o, si no, el que está en marcha.
compose() {
  LUMEN_COMMIT="${commit:-$(cat "$state/desplegado" 2>/dev/null || true)}" docker compose --env-file "$config" -f docker-compose.yml -f infra/online/compose.yml "$@"
}

# El mismo cerrojo que las órdenes automáticas, que ya vienen con él: nada despliega, copia ni restaura
# a la vez.
solo() { exec 9>/run/lumen.lock && flock 9; }

# Si la versión nueva no responde, vuelve la imagen anterior. Las migraciones ya aplicadas se quedan.
desplegar() {
  local previous current backup commit
  previous="$(docker image inspect --format '{{.Id}}' lumen-server 2>/dev/null || true)"
  backup="$(docker image inspect --format '{{.Id}}' lumen-backup 2>/dev/null || true)"
  current="$(git rev-parse HEAD)"
  commit="$current"
  compose --profile backup build
  if ! compose up -d --remove-orphans --wait --wait-timeout 300; then
    compose logs --tail 50 server >&2
    echo "$current" >>"$state/averiado"
    commit=
    if [[ -n "$previous" ]]; then
      docker tag "$previous" lumen-server
      # La copia de la noche, con la misma versión: la nueva puede buscar una base que no llegó a crearse.
      if [[ -n "$backup" ]]; then docker tag "$backup" lumen-backup; fi
      compose up -d --no-build --wait --wait-timeout 300
    fi
    return 1
  fi
  # Para `volver`: la que estaba en marcha, salvo que sea la misma.
  if [[ -s "$state/desplegado" && "$(cat "$state/desplegado")" != "$current" ]]; then
    cp "$state/desplegado" "$state/anterior"
  fi
  echo "$current" >"$state/desplegado"
  docker image prune -f >/dev/null
  docker builder prune -f --filter until=168h >/dev/null
}

# Se apunta qué commit está en marcha y cuál no arrancó: uno que solo no se pudo construir (sin red) se
# vuelve a intentar en la pasada siguiente, y uno que no responde no se repite cada 5 minutos.
actualizar() {
  local branch latest
  branch="$(sed -n 's/^LUMEN_BRANCH=//p' "$config")"
  git fetch -q origin "$branch"
  latest="$(git rev-parse FETCH_HEAD)"
  grep -qxs "$latest" "$state/desplegado" "$state/averiado" && return 0
  git checkout -q --detach "$latest"
  desplegar
}

# La versión que se deja se apunta como averiada: si no, la pasada siguiente la volvería a poner.
volver() {
  local bad
  [[ -s "$state/anterior" ]] || { echo 'No hay ninguna versión anterior apuntada' >&2; return 1; }
  bad="$(cat "$state/desplegado")"
  git checkout -q --detach "$(cat "$state/anterior")"
  desplegar
  echo "$bad" >>"$state/averiado"
  # Lo apuntado ahora es la averiada: volver otra vez no puede ponerla.
  rm "$state/anterior"
}

estado() {
  echo "En marcha:  $(cat "$state/desplegado" 2>/dev/null || echo '?')"
  echo "Averiada:   $(tail -n 1 "$state/averiado" 2>/dev/null || echo 'ninguna')"
  echo "Copias:     $(find "$backups" -mindepth 1 -maxdepth 1 -name '20??-??-??*' ! -name '*.parcial' -printf '%f\n' | sort | tail -3 | xargs)"
  echo "Comprobada: $(cat "$state/comprobada" 2>/dev/null || echo 'nunca')"
  echo "Apartadas:  $(compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d postgres -Atc "select datname from pg_database where datname like \$\$%_anterior\$\$"' | xargs)"
  df -h --output=avail,pcent "$backups" | sed '1s/^/Disco:\n/'
}

case "${1:-}" in
  desplegar)
    solo
    desplegar
    ;;
  actualizar) actualizar ;;
  copia)
    compose run --rm backup copia
    find "$backups" -mindepth 1 -maxdepth 1 -type d -name '20??-??-??*' -mtime +14 -exec rm -r {} +
    ;;
  comprobar)
    compose run --rm backup comprobar
    date -u +%F >"$state/comprobada"
    ;;
  repetir-bajas | terminar) compose run --rm backup "$1" ;;
  volver)
    solo
    volver
    ;;
  estado) estado ;;
  restaurar)
    solo
    compose stop server
    # Si alguna base no vale no se ha tocado nada: el servidor vuelve igual, con lo que había.
    status=0
    compose run --rm backup restaurar "${2:-}" || status=$?
    compose up -d --no-build --wait --wait-timeout 300 server
    exit "$status"
    ;;
  compose) compose "${@:2}" ;;
  *) sed -n '2,15s/^# \{0,1\}//p' "$0" >&2; exit 2 ;;
esac

#!/usr/bin/env bash
# Prepara una máquina nueva (Ubuntu 24.04 o Debian 13, amd64 o arm64) y deja LUMEN en marcha.
#
#   sudo ./instalar.sh [DOMINIO]
#
# Sin dominio propio usa IP.sslip.io, un nombre gratuito que apunta a la IP que lleva escrita.
#
# Se puede repetir: no cambia las claves que ya existen. El repositorio tiene que estar en /opt/lumen
# (docs/ALOJAMIENTO.md explica cómo llega ahí con una llave de solo lectura).
set -euo pipefail

domain="${1:-$(curl -fsS4 https://api.ipify.org | tr . -).sslip.io}"
[[ "$domain" =~ ^[a-z0-9.-]+$ ]] || { echo "Dominio no válido: $domain" >&2; exit 2; }
[[ $EUID -eq 0 ]] || { echo 'Hace falta ser root (sudo).' >&2; exit 2; }
# La IP con la que los móviles llegan a las llamadas: la misma a la que apunta el dominio.
ip="$(getent ahostsv4 "$domain" | awk 'NR == 1 { print $1 }')"
[[ -n "$ip" ]] || { echo "$domain no apunta a ninguna IP" >&2; exit 2; }
app=/opt/lumen
config=/etc/lumen/lumen.env
cd "$app"

echo '▶ Sistema: Docker, actualizaciones de seguridad y cortafuegos'
export DEBIAN_FRONTEND=noninteractive
. /etc/os-release
apt-get update -q
apt-get install -qy ca-certificates curl git unattended-upgrades
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID $VERSION_CODENAME stable" \
    >/etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -qy docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' \
  >/etc/apt/apt.conf.d/20auto-upgrades
# Oracle Cloud trae su propio cortafuegos (solo SSH) y ufw lo rompe. En cualquier caso, los puertos de
# los contenedores los abre Docker; el resto de la máquina queda cerrado.
if [[ ! -f /etc/iptables/rules.v4 ]]; then
  apt-get install -qy ufw
  ufw allow OpenSSH
  ufw --force enable
fi

# Construir la imagen pide más memoria que servirla: con 4 GB hace falta algo de intercambio.
if [[ -z "$(swapon --noheadings)" ]]; then
  fallocate -l 3G /swapfile
  chmod 0600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi

echo '▶ Claves'
install -d -m 0700 /etc/lumen
# El contenedor de copias escribe como el usuario «node» (1000).
install -d -m 0700 -o 1000 -g 1000 /var/backups/lumen
touch "$config"
chmod 0600 "$config"
# Escribe NOMBRE=valor solo si aún no está: repetir la instalación nunca cambia una clave.
keep() { grep -q "^$1=" "$config" || printf '%s=%s\n' "$1" "$2" >>"$config"; }
hex() { openssl rand -hex 24; }
key() { openssl rand -base64 32; }
keep POSTGRES_USER lumen
for name in POSTGRES_PASSWORD S3_SECRET_KEY LIVEKIT_API_SECRET DEV_OUTBOX_KEY; do
  keep "$name" "$(hex)"
done
for name in IDENTITY_MASTER_KEY CITAS_MASTER_KEY STAFF_MASTER_KEY BACKUP_KEY; do
  keep "$name" "$(key)"
done
keep S3_ACCESS_KEY lumen
keep LIVEKIT_API_KEY lumen
keep LUMEN_PILLARS ''
keep LUMEN_BRANCH beta
sed -i '/^LUMEN_\(DOMAIN\|IP\)=/d' "$config"
printf 'LUMEN_DOMAIN=%s\nLUMEN_IP=%s\n' "$domain" "$ip" >>"$config"

echo '▶ Servicios: arranque, actualización cada 5 minutos y copia cada noche'
ln -sf "$app/infra/online/lumen.sh" /usr/local/sbin/lumen
install -m 0644 infra/online/systemd/* /etc/systemd/system/
systemctl daemon-reload
lumen desplegar
systemctl enable --now lumen-actualizar.timer lumen-copia.timer lumen-comprobar.timer
echo "✓ LUMEN en https://$domain"

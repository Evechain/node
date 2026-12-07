#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "$#" -lt 1 || "$#" -gt 2 ]]; then
  echo "Usage: sudo bash scripts/setup-first-run.sh <dashboard-hostname> [existing-data-directory]" >&2
  exit 2
fi

host="$1"
if [[ ! "$host" =~ ^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z0-9-]{2,63}$ ]] ||
   [[ "$host" == *".local" ]] ||
   [[ "$host" == *".localhost" ]] ||
   [[ "$host" == *".internal" ]] ||
   [[ "$host" == *".test" ]] ||
   [[ "$host" == *".example" ]] ||
   [[ "$host" == "example.com" ]] ||
   [[ "$host" == "example.org" ]] ||
   [[ "$host" == "example.net" ]]; then
  echo "Enter a real public DNS hostname, for example node.evechain.org." >&2
  exit 2
fi

if [[ "$EUID" -ne 0 ]]; then
  echo "Run this setup helper with sudo so it can create a protected system environment file." >&2
  exit 1
fi

if ! command -v openssl >/dev/null 2>&1; then
  echo "openssl is required to generate the one-time setup token." >&2
  exit 1
fi

env_file="/etc/evechain/node-console.env"
data_dir="${2:-${EVECHAIN_NODE_DATA_DIR:-/var/lib/evechain-node-console}}"
admin_exists=false
if [[ -f "$data_dir/admin.json" ]]; then
  admin_exists=true
fi

install -d -m 0750 "$(dirname "$env_file")"
if [[ -L "$env_file" ]]; then
  echo "Refusing to update a symlinked environment file: $env_file" >&2
  exit 1
fi

token=""
if [[ "$admin_exists" == false ]]; then
  token="$(openssl rand -hex 32)"
fi

temporary="$(mktemp "$env_file.XXXXXX")"
trap 'rm -f "$temporary"' EXIT
if [[ -f "$env_file" ]]; then
  awk '
    !/^[[:space:]]*EVECHAIN_NODE_SETUP_TOKEN=/ &&
    !/^[[:space:]]*EVECHAIN_NODE_DASHBOARD_PUBLIC_URL=/ &&
    !/^[[:space:]]*EVECHAIN_NODE_DASHBOARD_COOKIE_SECURE=/
  ' "$env_file" > "$temporary"
fi

if [[ "$admin_exists" == false ]]; then
  printf 'EVECHAIN_NODE_SETUP_TOKEN=%s\n' "$token" >> "$temporary"
fi
cat >> "$temporary" <<EOF
EVECHAIN_NODE_DASHBOARD_PUBLIC_URL=https://$host
EVECHAIN_NODE_DASHBOARD_COOKIE_SECURE=true
EOF
chown root:root "$temporary"
chmod 0600 "$temporary"
mv "$temporary" "$env_file"
trap - EXIT

if systemctl is-active --quiet evechain-node-console; then
  if ! systemctl restart evechain-node-console; then
    echo "The environment file was written, but the console restart failed. Check systemctl status before continuing." >&2
    exit 1
  fi
fi

if [[ "$admin_exists" == true ]]; then
  cat <<EOF

Node Console environment configuration updated.

Environment file:
  $env_file

Dashboard:
  https://$host

An administrator record already exists under:
  $data_dir/admin.json

No first-run token was generated. If the password is unknown, issue a
one-time recovery token using scripts/issue-admin-recovery-token.sh with
the same data directory.
EOF
else
  cat <<EOF

Node Console first-run configuration created.

Environment file:
  $env_file

Dashboard:
  https://$host

ONE-TIME SETUP TOKEN (copy it to the first-run setup screen now):
  $token

This token can create the first administrator only. The administrator record
is stored as a scrypt hash. After the first administrator is created, remove
EVECHAIN_NODE_SETUP_TOKEN from the environment file and restart the service.

DNS and HTTPS are not configured by this helper. Point the dashboard hostname
to this server and configure the Caddy site before opening the dashboard.
EOF
fi

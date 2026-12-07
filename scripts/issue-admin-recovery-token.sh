#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "$#" -gt 1 ]]; then
  echo "Usage: sudo bash scripts/issue-admin-recovery-token.sh [existing-data-directory]" >&2
  exit 2
fi
[[ "$EUID" -eq 0 ]] || { echo "Run this helper with sudo." >&2; exit 1; }

env_file="${EVECHAIN_NODE_CONSOLE_ENV_FILE:-/etc/evechain/node-console.env}"
data_dir="${1:-${EVECHAIN_NODE_DATA_DIR:-/var/lib/evechain-node-console}}"
admin_file="$data_dir/admin.json"

[[ -f "$env_file" && ! -L "$env_file" ]] || { echo "Node Console environment file not found: $env_file" >&2; exit 1; }
[[ -f "$admin_file" && ! -L "$admin_file" ]] || { echo "No administrator record exists yet. Use setup-first-run.sh instead." >&2; exit 1; }
command -v openssl >/dev/null 2>&1 || { echo "openssl is required." >&2; exit 1; }

token="$(openssl rand -hex 32)"
temporary="$(mktemp "$env_file.XXXXXX")"
trap 'rm -f "$temporary"' EXIT
awk '!/^[[:space:]]*EVECHAIN_NODE_ADMIN_RECOVERY_TOKEN=/' "$env_file" > "$temporary"
printf '\nEVECHAIN_NODE_ADMIN_RECOVERY_TOKEN=%s\n' "$token" >> "$temporary"
chown root:root "$temporary"
chmod 0600 "$temporary"
mv "$temporary" "$env_file"
trap - EXIT

service_message="The console service is not installed or is not running. Start it after completing the setup."
if systemctl is-active --quiet evechain-node-console; then
  if systemctl restart evechain-node-console; then
    service_message="The console service has been restarted and has loaded the recovery token."
  else
    service_message="The environment file was updated, but the service restart failed. Check systemctl status and restart the console before using the token."
  fi
fi

cat <<EOF

One-time administrator recovery token issued.

Enter this token using "Forgot administrator password?" on the HTTPS dashboard,
then choose a new password of at least 20 characters.

TOKEN (shown once):
$token

$service_message

After the password has been reset, remove the token from:
  $env_file

Run:
  sudo sed -i '/^EVECHAIN_NODE_ADMIN_RECOVERY_TOKEN=/d' $env_file
  sudo systemctl restart evechain-node-console

The console records the token hash after successful recovery and refuses to
reuse the same token. Generate a new token with this helper for a future reset.
EOF

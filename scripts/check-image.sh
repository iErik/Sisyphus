#!/usr/bin/env bash
# Builds the production image and tries it out the way someone would install it, with the commands from
# the README. It needs only Docker. Everything it creates has a name of its own, so it never touches
# another installation, and is deleted at the end.
set -euo pipefail
cd "$(dirname "$0")/.."

# The shell's own settings would win over those in the .env file.
unset PUBLIC_URL DATABASE_PASSWORD AUTH_SECRET TRUSTED_PROXIES LISTEN_ADDRESS
unset SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASSWORD SMTP_FROM SMTP_ENCRYPTION
# Below the ports that systems hand out, so that nothing takes it in the meantime. Docker's own choice
# (port 0) doesn't work: if macOS already uses it, the container runs without any port.
export LISTEN_PORT=$((20000 + RANDOM % 10000))
while (: <>"/dev/tcp/127.0.0.1/$LISTEN_PORT") 2>/dev/null; do LISTEN_PORT=$((LISTEN_PORT + 1)); done
address=127.0.0.1:$LISTEN_PORT
project=sisyphus-check-$$-$RANDOM
work=$(mktemp -d)

compose() {
  docker compose --file compose.yml --project-name "$project" --env-file "$work/.env" "$@"
}

clean_up() {
  local status=$?
  trap - EXIT
  trap '' INT TERM HUP
  if [ -e "$work/started" ]; then
    # The secrets are the only values of this shape. Nothing logs them, but this makes sure.
    if [ "$status" -ne 0 ]; then
      compose ps --all || true
      compose logs --no-color --tail 100 2>&1 | sed -E 's/[0-9a-f]{64}/(secret)/g' || true
    fi
    compose down --volumes --rmi local --timeout 5 >"$work/down" 2>&1 || cat "$work/down" >&2
  fi
  rm -rf "$work"
  exit "$status"
}
trap clean_up EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

fail() {
  echo "FAILED: $1" >&2
  exit 1
}
equal() { [ "$2" = "$3" ] || fail "$1: expected '$3', got '$2'"; }
in_app() { compose exec -T app "$@"; }
# Prints the HTTP status, or 000 if nothing answers.
status_of() { curl --silent --max-time 10 --output /dev/null --write-out '%{http_code}' "$@" || true; }
start() {
  compose "${start_command[@]}" || fail "it doesn't start"
  # By default, other machines can't reach it.
  equal 'its address' "$(compose port app 3000)" "$address"
}
write_settings() { (cd "$work" && bash -c "$settings_command"); }

settings_command=$(grep '^(umask' README.md) || fail 'the README has no command that writes the settings'
start_line=$(grep '^docker compose up' README.md) || fail 'the README has no command that starts Sisyphus'
read -ra start_command <<<"${start_line#docker compose }"

echo '== Settings'
write_settings || fail "the README's command doesn't write the settings"
settings=$(cat "$work/.env")
equal 'who can read .env' "$(ls -l "$work/.env" | cut -c 1-10)" '-rw-------'
if write_settings 2>/dev/null; then fail "the README's command ran again over an existing file"; fi
equal '.env after a second try' "$(cat "$work/.env")" "$settings"
for name in PUBLIC_URL DATABASE_PASSWORD AUTH_SECRET; do
  grep -v "^$name=" <<<"$settings" >"$work/.env"
  if message=$(compose config --quiet 2>&1); then fail "it accepts settings without $name"; fi
  [[ $message == *"$name"*README.md* ]] || fail "without $name, it only says: $message"
done
echo "$settings" >"$work/.env"

echo '== Start'
touch "$work/started"
start
equal 'ports of the database' "$(docker inspect --format '{{.HostConfig.PortBindings}}' "$(compose ps --quiet database)")" 'map[]'
equal 'a page' "$(status_of --header 'accept: text/html' "http://$address/any/page")" 200
equal 'an unknown API path' "$(status_of --header 'accept: text/html' "http://$address/auth/nothing")" 404

echo '== Image'
[ "$(in_app id -u)" != 0 ] || fail 'it runs as root'
if in_app touch /app/file 2>/dev/null; then fail 'it can change its own code'; fi
in_app sh -c 'echo kept >/data/attachments/file' || fail "it can't write attachments"
unwanted=$(in_app sh -c '
  find / -xdev -name node_modules -prune -o \( -name ".env*" -o -name .git -o -name "*.test.*" \) -print 2>/dev/null
  true')
equal 'private files in the image' "$unwanted" ''
packages=$(in_app ls node_modules/.pnpm) || fail "can't list the packages"
if grep -E '^(@playwright|drizzle-kit|eslint|smtp-server|typescript|vite|vitest)[@+]' <<<"$packages"; then
  fail 'it has development packages'
fi
if in_app sh -c 'command -v npm || command -v pnpm'; then fail 'it has a package manager'; fi

echo '== Data'
account='{"name":"Ada","email":"ada@example.com","password":"push the boulder up"}'
equal 'creating an account' "$(status_of --data "$account" "http://$address/auth/setup")" 200
check_data() {
  equal "signing in after $1" "$(status_of --data "$account" "http://$address/auth/sign-in")" 200
  equal "the attachment after $1" "$(in_app cat /data/attachments/file 2>&1)" kept
}
compose restart
start
check_data 'a restart'
compose down
start
check_data 'new containers'

echo '== Reset link'
# Shows neither the link nor the rest of the output, because the link would let anyone in.
create_link=(node packages/backend/src/reset-links/create-reset-link.ts)
has_link() { grep -qE '^http://localhost:3000/reset#[A-Za-z0-9_-]{43}$'; }
in_app "${create_link[@]}" ada@example.com | has_link || fail 'the command prints no link while the server runs'
if message=$(in_app "${create_link[@]}" nobody@example.com 2>&1); then fail 'it accepts an unknown email'; fi
[[ $message == *'no account with this email'* ]] || fail "with an unknown email, it only says: $message"
log=$(compose logs app)
if [[ $log == *'/reset#'* ]]; then fail "the link is in the server's log"; fi

echo '== Stop'
# Also the database, which the command then has to start.
compose stop
compose run --rm -T app "${create_link[@]}" ada@example.com | has_link || fail 'the command prints no link while everything is stopped'
equal 'exit code' "$(docker inspect --format '{{.State.ExitCode}}' "$(compose ps --all --quiet app)")" 0
public_secret=$(grep '^AUTH_SECRET=' .env.example) || fail '.env.example has no AUTH_SECRET'
# With a time limit, because a server that accepts it would keep running.
message=$(compose run --rm --no-deps --env "$public_secret" app timeout 10 node packages/backend/src/index.ts 2>&1) || true
[[ $message == *'AUTH_SECRET is the public one'* ]] || fail "with the public secret, it only says: $message"

echo '== Email settings'
# One that needs others. The error shows that the settings in .env reach the server.
for setting in SMTP_HOST=mail SMTP_PORT=25 SMTP_USER=ada SMTP_PASSWORD=x SMTP_FROM=ada@example.com SMTP_ENCRYPTION=off; do
  echo "$settings" >"$work/.env"
  echo "$setting" >>"$work/.env"
  message=$(compose run --rm --no-deps app timeout 10 node packages/backend/src/index.ts 2>&1) || true
  [[ $message == *'the other SMTP settings need it'* ]] || fail "with only ${setting%=*}, it says: $message"
done

echo 'The image works'

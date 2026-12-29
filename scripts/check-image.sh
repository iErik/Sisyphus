#!/usr/bin/env bash
# Tries out the production image the way someone would install it, with the commands from
# docs/self-hosting.md. It needs only Docker and Git. Everything it creates has a name of its own, so it
# never touches another installation, and is deleted at the end.
#
# check-image.sh           builds the image
# check-image.sh <image>   takes one that's already on this machine, and never builds or downloads it
set -euo pipefail
image=${1-}
cd "$(dirname "$0")/.."

# The shell's own settings would win over those in the .env file.
unset SISYPHUS_VERSION PUBLIC_URL DATABASE_PASSWORD AUTH_SECRET TRUSTED_PROXIES SOURCE_URL LISTEN_ADDRESS
unset SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASSWORD SMTP_FROM SMTP_ENCRYPTION
unset "${!COMPOSE_@}"
# Below the ports that systems hand out, so that nothing takes it in the meantime. Docker's own choice
# (port 0) doesn't work: if macOS already uses it, the container runs without any port.
find_port() {
  local port=$((20000 + RANDOM % 10000))
  while (: <>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; do port=$((port + 1)); done
  echo "$port"
}
LISTEN_PORT=$(find_port)
export LISTEN_PORT
address=127.0.0.1:$LISTEN_PORT
readonly project=sisyphus-check-$$-$RANDOM
work=$(cd "$(mktemp -d)" && pwd -P)
copy=$work/sisyphus

# The guide's commands don't say which installation they're for, so these variables do.
export COMPOSE_PROJECT_NAME=$project COMPOSE_FILE=$copy/compose.yml COMPOSE_ENV_FILES=$copy/.env
compose() { docker compose --project-name "$project" "$@"; }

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
    compose down --volumes --timeout 5 >"$work/down" 2>&1 || cat "$work/down" >&2
  fi
  docker image rm "$project-app" >/dev/null 2>&1 || true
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

guide=docs/self-hosting.md
# Writes each of the guide's blocks that has a language to a file, and lists them: the language, the
# heading above it and the file.
mkdir "$work/blocks"
awk -v folder="$work/blocks" '
  /^ *```/ {
    inside = !inside; file = ""; sub(/^ *```/, "")
    if (inside && $0) { file = sprintf("%s/%03d", folder, ++count); printf "" > file; print $0 "\t" heading "\t" file }
    next
  }
  !inside && /^#+ / { sub(/^#+ /, ""); heading = $0; next }
  file { print > file }' "$guide" >"$work/list"
# Prints the names of the files with the blocks in one language under one heading.
find_blocks() {
  local blocks block
  blocks=$(awk -F '\t' -v language="$2" -v heading="$1" '$1 == language && $2 == heading { print $3 }' "$work/list")
  [ -n "$blocks" ] || fail "the guide has no $2 block under the heading '$1'"
  while IFS= read -r block; do
    grep -q '[^[:space:]]' "$block" || fail "the guide has an empty $2 block under '$1'"
  done <<<"$blocks"
  echo "$blocks"
}
mode_of() { ls -l "$1" | cut -c 1-10; }
# Stops unless a command of the guide would reach this check's own installation. Two things make sure of
# that: the variables, and the name in the copy of compose.yml.
check_target() {
  local target
  target=$(bash -c 'echo "${COMPOSE_PROJECT_NAME-} ${COMPOSE_FILE-} ${COMPOSE_ENV_FILES-}"')
  [[ $target == "$project $copy/compose.yml"*" $copy/.env" ]] || fail "the guide's commands would run against '$target'"
  equal 'the name in the copy of compose.yml' "$(grep '^name:' "$copy/compose.yml")" "name: $project"
  # Options before the command, such as another project name, would win over the variables.
  if sed -E 's/docker compose [a-z]//g' "$1" | grep docker; then fail 'this command of the guide could reach other installations'; fi
}
tried=
# Runs the guide's commands under one heading, as they are.
follow() {
  local blocks block
  blocks=$(find_blocks "$1" bash) || exit 1
  while IFS= read -r block; do
    check_target "$block"
    (cd "$copy" && bash -euo pipefail "$block" </dev/null) || fail "a command under '$1' in the guide doesn't work: $(cat "$block")"
  done <<<"$blocks"
  tried+="$1"$'\n'
}
start() {
  follow 'Start Sisyphus'
  # By default, other machines can't reach it.
  equal 'its address' "$(compose port app 3000)" "$address"
  equal 'the image that runs' "$(docker inspect --format '{{.Image}}' "$(compose ps --quiet app)")" "$image_id"
}

# A copy that only its owner can read, as someone with a strict umask gets when cloning.
mkdir "$copy"
git ls-files -z --cached --others --exclude-standard | COPYFILE_DISABLE=1 tar --null -T - -cf - |
  (umask 077 && tar -x --no-same-permissions -f - -C "$copy")
equal 'who can read the copy' "$(mode_of "$copy/package.json")" '-rw-------'
sed "s/^name: sisyphus$/name: $project/" compose.yml >"$copy/compose.yml"
version=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' packages/backend/package.json)
if [ "$image" ]; then
  image_id=$(docker image inspect --format '{{.Id}}' "$image") || fail "there is no image $image on this machine"
  label() { docker image inspect --format "{{index .Config.Labels \"org.opencontainers.image.$1\"}}" "$image"; }
  # Only a release adds labels, and then all of them.
  if [ "${GITHUB_REF_TYPE-}" = tag ] || [ "$(label version)" ]; then
    for name in source version revision created licenses; do [ "$(label $name)" ] || fail "it has no label '$name'"; done
    version=$(label version)
  fi
else
  image=$project-app
  # Compose asks for all settings, also when it only builds.
  COMPOSE_FILE=$copy/compose.yml:$copy/compose.build.yml COMPOSE_ENV_FILES=/dev/null \
    PUBLIC_URL=- DATABASE_PASSWORD=- AUTH_SECRET=- docker compose build app
  image_id=$(docker image inspect --format '{{.Id}}' "$image") || fail "compose.build.yml doesn't build $image"
fi
# The guide's commands use the published image. This replaces it, and never downloads another.
echo "services: { app: { image: '$image', pull_policy: never } }" >"$copy/compose.check.yml"
COMPOSE_FILE+=:$copy/compose.check.yml

echo '== Settings'
follow 'Write the settings'
settings=$(cat "$copy/.env")
equal 'who can read .env' "$(mode_of "$copy/.env")" '-rw-------'
if (follow 'Write the settings') 2>/dev/null; then fail "the guide's command ran again over an existing file"; fi
equal '.env after a second try' "$(cat "$copy/.env")" "$settings"
for name in PUBLIC_URL DATABASE_PASSWORD AUTH_SECRET; do
  grep -v "^$name=" <<<"$settings" >"$copy/.env"
  if message=$(compose config --quiet 2>&1); then fail "it accepts settings without $name"; fi
  [[ $message == *"$name"*" https://github.com/iErik/Sisyphus/blob/master/$guide"* ]] || fail "without $name, it only says: $message"
done
echo "$settings" >"$copy/.env"
# What people get, who have only compose.yml.
published() { COMPOSE_FILE=$copy/compose.yml compose config --images | grep sisyphus; }
equal 'the image without a version' "$(published)" ghcr.io/ierik/sisyphus:latest
equal 'the image with a version' "$(SISYPHUS_VERSION=0.1.0 published)" ghcr.io/ierik/sisyphus:0.1.0

echo '== Start'
touch "$work/started"
start
equal 'ports of the database' "$(docker inspect --format '{{.HostConfig.PortBindings}}' "$(compose ps --quiet database)")" 'map[]'
equal 'a page' "$(status_of --header 'accept: text/html' "http://$address/any/page")" 200
equal 'an unknown API path' "$(status_of --header 'accept: text/html' "http://$address/auth/nothing")" 404
about_server() { curl --silent --max-time 10 --json '{"query":"{ server { version sourceUrl } }"}' "http://$address/graphql"; }
equal 'its version and source code' "$(about_server)" \
  "{\"data\":{\"server\":{\"version\":\"$version\",\"sourceUrl\":\"https://github.com/iErik/Sisyphus\"}}}"

echo '== Image'
[ "$(in_app id -u)" != 0 ] || fail 'it runs as root'
equal 'files that it may not read' "$(in_app find /app ! -type l ! -readable -print -quit 2>&1)" ''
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
follow 'Stop'
start
check_data 'new containers'

echo '== Backup'
query() { compose exec -T database psql --username sisyphus --no-align --tuples-only --command "$1" </dev/null; }
follow 'Back up'
query "update account set email = 'later@example.com'" >/dev/null
in_app sh -c 'cd /data/attachments && echo later >file && echo new >new'
cp "$copy"/database-*.dump "$copy/database.dump"
cp "$copy"/attachments-*.tar "$copy/attachments.tar"
equal 'who can read the backup' "$(mode_of "$copy"/database-*.dump)" '-rw-------'
follow 'Prepare'
# Leaves only the start of one of the files, which the guide has to notice before it deletes anything.
check_damaged() {
  mv "$copy/$1" "$work/whole"
  head -c "$2" "$work/whole" >"$copy/$1"
  if (follow 'Check the backup') >/dev/null 2>&1; then fail "the guide doesn't notice a damaged $1"; fi
  mv "$work/whole" "$copy/$1"
}
# Without its end, it still starts like a whole one.
check_damaged database.dump $(($(wc -c <"$copy/database.dump") - 50))
# The names of the folder and the file, and a part of what's in the file.
check_damaged attachments.tar 1026
follow 'Check the backup'
follow 'Put the backup back'
check_data 'restoring over existing data'
equal 'the attachments after restoring' "$(in_app ls /data/attachments)" file
compose down --volumes
follow 'Check the backup'
follow 'Put the backup back'
check_data 'restoring on a new machine'

echo '== Reset link'
# Shows neither the link nor the rest of the output, because the link would let anyone in.
create_link=(node packages/backend/src/reset-links/create-reset-link.ts)
has_link() { grep -qE '^http://localhost:3000/reset#[A-Za-z0-9_-]{43}$'; }
follow 'Let someone back in' >"$work/link"
has_link <"$work/link" || fail 'the command prints no link while the server runs'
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
  echo "$settings" >"$copy/.env"
  echo "$setting" >>"$copy/.env"
  message=$(compose run --rm --no-deps app timeout 10 node packages/backend/src/index.ts 2>&1) || true
  [[ $message == *'the other SMTP settings need it'* ]] || fail "with only ${setting%=*}, it says: $message"
done

# The guide's example has a password that needs its quotes.
example=$(find_blocks 'Send links by email' env) || exit 1
cat - "$example" <<<"$settings" >"$copy/.env"
password=$(sed -n "s/^SMTP_PASSWORD='\(.*\)'$/\1/p" "$example")
[[ $password == *'$'* ]] || fail "the guide's example has no password with a \$ in single quotes"
equal 'the password for email' "$(compose run --rm --no-deps -T app node -p process.env.SMTP_PASSWORD)" "$password"
echo "$settings" >"$copy/.env"

echo '== Caddy'
yaml=$(find_blocks 'Add Caddy' yaml) || exit 1
# The guide's own addresses may be in use here, by a real installation or another check. These are set
# aside for tests of networks.
range=198.$((18 + $$ / 256 % 2)).$(($$ % 256))
sed "s/10\.213\.64\./$range./g" "$yaml" >"$copy/compose.override.yml"
if grep -F 10.213. "$copy/compose.override.yml"; then fail "Caddy's file still has the guide's own addresses"; fi
equal 'the services with the file from the guide' \
  "$(cd "$copy" && env -u COMPOSE_FILE docker compose --project-name "$project" config --services | sort | xargs)" 'app caddy database'
secure_port=$(find_port)
echo "services: { caddy: { ports: !override ['127.0.0.1:$secure_port:443'] } }" >"$copy/ports.yml"
COMPOSE_FILE+=:$copy/compose.override.yml:$copy/ports.yml
# For this name, Caddy makes a certificate of its own instead of asking for a real one.
sed 's#^PUBLIC_URL=.*#PUBLIC_URL=https://localhost#' <<<"$settings" >"$copy/.env"
echo 'SOURCE_URL=https://git.example.com/fork' >>"$copy/.env"
start
[[ $(about_server) == *'"sourceUrl":"https://git.example.com/fork"'* ]] || fail "SOURCE_URL doesn't reach the server"
compose cp caddy:/data/caddy/pki/authorities/local/root.crt "$work/root.crt" 2>/dev/null || fail 'Caddy has no certificate'
secure=(--cacert "$work/root.crt" --connect-to "localhost:443:127.0.0.1:$secure_port")
equal 'the HTTP version' "$(curl --silent --max-time 10 "${secure[@]}" --output /dev/null --write-out '%{http_version}' https://localhost/health)" 2
query 'truncate address_attempt' >/dev/null
# Each of these is a visitor with an address of its own, who claims to be someone else every time.
for family in 4 6; do
  visitor=$(compose run --rm --no-deps -T app node -e '
    const attempt = (number) => new Promise((resolve, reject) => {
      const headers = { host: "localhost", "x-forwarded-for": `203.0.113.${number}` };
      const options = { host: "caddy", family: Number(process.argv[1]), servername: "localhost", rejectUnauthorized: false };
      const request = require("https").request({ ...options, headers, agent: false, method: "POST", path: "/auth/sign-in" }, (answer) => {
        resolve([answer.statusCode, answer.socket.localAddress]);
        answer.resume();
      });
      request.on("error", reject).end(JSON.stringify({ email: `${number}@example.com`, password: "not the password" }));
    });
    (async () => {
      const answers = [];
      for (let number = 1; number <= 6; number++) answers.push(await attempt(number));
      console.log(answers.map(([status]) => status).join(" "), answers[0][1]);
    })();' "$family" 2>"$work/visitor") || fail "a visitor over IPv$family can't reach Caddy: $(cat "$work/visitor")"
  equal "sign-ins over IPv$family" "${visitor% *}" '401 401 401 401 401 429'
  if [ "$family" = 4 ]; then equal 'the address that Sisyphus sees' "$(query 'select key from address_attempt')" "${visitor##* }|/sign-in/email"; fi
done
equal 'a sign-in by someone else' "$(status_of "${secure[@]}" --data "$account" https://localhost/auth/sign-in)" 200

echo '== Remove'
volumes() { docker volume ls --quiet --filter "label=com.docker.compose.project=$project"; }
[ -n "$(volumes)" ] || fail "can't find its volumes"
follow 'Remove'
equal 'its volumes after removing it' "$(volumes)" ''

while IFS= read -r heading; do
  [[ $'\n'$tried == *$'\n'"$heading"$'\n'* ]] || fail "nothing tries the commands under '$heading' in the guide"
done < <(awk -F '\t' '$1 == "bash" { print $2 }' "$work/list" | uniq)

echo 'The image works'

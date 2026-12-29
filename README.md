# Sisyphus

A self-hostable issue tracker with a web interface and a desktop app. It's in early development and can't be used yet.

## Run your own server

[The self-hosting guide](docs/self-hosting.md) explains how to install Sisyphus with Docker, open it to others, update it and back it up.

## Development

[Nix](https://nixos.org/download/) provides the development tools, including Node, pnpm and Rust. You don't need to install any of them yourself.

### What to install

- Git
- Nix, with [flakes enabled](#enable-flakes)
- Docker
- [direnv](https://direnv.net/) 2.29 or later (optional), to load the tools automatically

Development works on Apple Silicon Macs, and on x86_64 and ARM Linux.

### Enable flakes

Some Nix installers enable flakes for you. If `nix develop` says that an experimental feature is disabled, add this line to `~/.config/nix/nix.conf`:

```
experimental-features = nix-command flakes
```

### Enter the development shell

With direnv, [set up its shell hook](https://direnv.net/docs/hook.html), then run this once in the repository:

```bash
direnv allow
```

The tools then load whenever you enter the directory.

Without direnv, start the shell yourself:

```bash
nix develop
```

To run a single command without staying in the shell, use `nix develop -c`:

```bash
nix develop -c node --version
```

The first time takes a while, because Nix downloads the tools.

### Run Sisyphus

With Docker running, enter these commands in the development shell:

```bash
pnpm install
cp .env.example .env
pnpm db:start
pnpm dev
```

Open http://localhost:5173 to use the app. A new server first asks you to create the admin account. The server listens on http://localhost:3000. Check it at http://localhost:3000/health.

The app's address is fixed, so only one worktree can run it at a time. To move the server, change `PORT` in `.env` and restart `pnpm dev`: the app follows it.

The server's settings are in `.env`, and `.env.example` explains them. If the server says that one is missing after an update, copy it from there.

`PUBLIC_URL` is the address where people open Sisyphus in a browser. The server refuses requests from any other website, except the desktop app's own addresses. In development it also accepts `http://localhost` with its own port, for the query editor below.

`AUTH_SECRET` signs the sessions of people who are signed in. The one in `.env.example` is public, so the server accepts it only in development. Keep it once people use the server, because changing it signs everyone out. To make one:

```bash
node -p "crypto.randomBytes(32).toString('base64')"
```

`SOURCE_URL` is where the source code of the server is. The avatar menu and the pages for signing in link to it, next to the version. If you run a modified version, change it to the address of your own code: the [license](LICENSE) asks you to offer that code to everyone who uses your server. Without this setting, the link leads to the original Sisyphus.

The server limits sign-ins, to stop people from guessing passwords. Both limits give the same answer, and people who are already signed in don't notice them:

- **For each client address:** 5 attempts in a minute, whether they work or not.
- **For each email:** 10 failures in 15 minutes, from any address and whether or not it has an account.

`TRUSTED_PROXIES` lists the reverse proxies in front of the server, such as Caddy, as IP addresses or ranges with commas between them. All requests then come from the proxy's address, so without this setting everyone shares the first limit. The server takes the client's address from the `X-Forwarded-For` header of a listed proxy. List only proxies: whoever connects from a listed address can claim to be any client. [The guide](docs/self-hosting.md#open-it-to-the-internet) has a setup that works.

In development, everyone shares one address, because requests come through Vite. If you get locked out, wait or clear the counts (with your own database's name, if it has another one):

```bash
docker compose --file compose.dev.yml exec database psql --username sisyphus sisyphus --command 'truncate address_attempt, failed_sign_in'
```

`pnpm db:start` runs PostgreSQL 18 on port 5433 and keeps its data between runs. To stop it, use `docker compose --file compose.dev.yml down`. Add `--volumes` to delete its data too.

All worktrees share this PostgreSQL server and, by default, one database. If a branch changes the tables, give its worktree a database of its own:

```bash
docker compose --file compose.dev.yml exec database createdb --username sisyphus my_branch
```

Then change the database name at the end of `DATABASE_URL` in that worktree's `.env`.

The GraphQL API is at `/graphql`. In development, opening http://localhost:3000/graphql in a browser shows an editor for trying out queries. It needs an internet connection.

### Run the checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:browser
pnpm test:image
```

The tests need PostgreSQL, so run `pnpm db:start` first. They create temporary databases of their own and never touch your development data.

`pnpm test:browser` builds the web UI and opens it in Chromium, without a window. Each test gets a database and server of its own on free ports, so `pnpm dev` can keep running. If a test fails, its screenshot and trace are in `browser-tests/test-results/`. To look through a trace, drop its `trace.zip` on https://trace.playwright.dev, which reads it in your browser without uploading it.

`pnpm test:image` builds the production image and tries it out with the commands from [the self-hosting guide](docs/self-hosting.md), so a change to the guide needs it too. It works in a private copy of the repository, with containers, data, networks and ports of its own, and deletes them at the end. To try an image that's already on your machine instead, add its name: `pnpm test:image sisyphus-app`.

To run the image for real, with your own changes, build it with `compose.build.yml`. Without that file, `compose.yml` downloads the published version:

```bash
docker compose --file compose.yml --file compose.build.yml up --build --detach --wait
```

The browser comes from the Nix shell, so never install one with Playwright. It only works with the same version of `@playwright/test`. If an update of Nix's packages changes the browser, the tests stop and name the version to set in `package.json`.

### Change the GraphQL API

Clients generate their types from `packages/backend/schema.graphql`. After changing the API, update that file and commit it:

```bash
pnpm schema:generate
```

### Change a GraphQL query in the frontend

The types of the frontend's queries are generated too. After changing a query or the API, update them and commit the result:

```bash
pnpm queries:generate
```

### Change the database tables

Edit the tables in `packages/backend`, then create the migration and commit it:

```bash
pnpm db:generate
```

The server applies new migrations when it starts. If several start at the same time, they take turns. Drizzle, which applies them, skips any that aren't dated later than the last one a database has. These checks catch those:

- **On pull requests**, new migrations must be dated later than those on the base branch and listed after them, and not in the future. Migrations that are already there can't be changed or deleted, and every SQL file must be in Drizzle's index, `meta/_journal.json`.
- **When the server starts**, it stops if the database would never get one of the migrations. It names them and changes nothing.

The server also stops, without changing anything, if the database has a migration that it doesn't know. That happens when someone goes back to an older version. In development, where branches often share a database, it logs a warning and starts. To avoid the warning, give the worktree [a database of its own](#run-sisyphus).

To run the first check yourself, pass it the commit to compare with:

```bash
git fetch origin master
pnpm db:check FETCH_HEAD
```

If another branch's migration is merged before yours, generate yours again:

1. Merge `master`. Git reports conflicts in the migrations if both branches added one.

   ```bash
   git fetch origin master
   git merge FETCH_HEAD
   ```

2. Resolve any conflicts outside `packages/backend/migrations`.
3. Replace the migrations with those on `master`, which removes yours. If you wrote any SQL in yours by hand, copy it first.

   ```bash
   git restore --source FETCH_HEAD --staged --worktree packages/backend/migrations
   ```

4. Generate yours again, then commit the result:

   ```bash
   pnpm db:generate
   ```

If your development database already has the old version of your migration, the server can't start with it anymore. Delete that database and create it again, or use another one, as described in [Run Sisyphus](#run-sisyphus).

### Make a release

On an up-to-date `master`, run this with a version, or with `patch`, `minor` or `major`:

```bash
pnpm release 0.2.0
```

It changes the version, and creates a commit and a tag on your machine. Check them, then run the `git push` that it prints. GitHub then runs all checks, builds the image, tries it on x86 and ARM, and publishes it with a release. A version such as `0.2.0-rc.1` is for trying things out: only people who ask for it get it.

If a step fails on GitHub, open the run and choose "Re-run failed jobs". A published version is never replaced, so if the code has to change, release a new version.

If someone merged in the meantime, GitHub refuses the push and nothing is released. Remove the commit and the tag, and start again:

```bash
git tag --delete v0.2.0
git reset --keep origin/master
git pull origin master
```

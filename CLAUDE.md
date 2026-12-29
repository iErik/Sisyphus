# Sisyphus

A self-hostable issue tracker, similar in scope to Linear, made up of a backend, a web front-end and a desktop app.

## Status

Planning is done. The development environment, the monorepo, a backend connected to PostgreSQL and a frontend that reads from it exist, with no features yet. The decisions below are settled; ask before deciding anything significant that they don't cover. Update this file as decisions land.

- **Audience:** the maintainer first, then anyone who wants to self-host. A hosted version is possible later. No billing.
- **Tenancy:** one workspace per installation. See ADR-0003.
- **Language:** TypeScript throughout, except for the small Rust layer that Tauri needs.
- **API:** GraphQL is the complete public API, and the frontend uses it with no private endpoints. REST covers only everyday issue actions for scripts. See ADR-0001.
- **GraphQL stack:** GraphQL Yoga, with Pothos defining the schema and its data loader plugin batching lookups. Don't use Pothos's Drizzle plugin while it requires a pre-release `drizzle-orm`. Fields are non-null unless they say otherwise. Moments use the `DateTime` type. Run `pnpm schema:generate` after changing the schema.
- **Errors:** feature code throws `ExpectedError` with a stable code for problems a client can act on. GraphQL sends the code in `extensions.code`. Plain HTTP routes answer `{ "error": { "code", "message" } }`, with the HTTP status that `error-answers.ts` gives the code, or 400. Any other error is logged, and clients get a generic message.
- **Logs:** never log a whole error from a query, because it holds the query's values, such as session tokens and password hashes. Use `describeError`.
- **Who may use the API:** GraphQL needs an account, except for fields marked `FOR_ANYONE`: only `server { version sourceUrl }` for now, plus introspection. Mark every top-level field `FOR_ANYONE` or `FOR_ACCOUNTS`. A field without a mark needs an account, at any depth. One field that needs an account refuses the whole request when signed out. See `packages/backend/src/graphql/access.ts`.
- **Permission rules:** feature functions receive the account that is asking and call `requireAccount` or `requireAdmin`, so that GraphQL, REST and MCP follow the same rules. Those that depend on the session itself, such as changing your own password, receive the session and call `requireSession`. The codes are `NOT_SIGNED_IN` and `NOT_ALLOWED`. See `packages/backend/src/accounts/permissions.ts`.
- **Query limits:** a depth of 10, a cost of 1,000, a request size of 1 MB, 10,000 tokens and 100 levels of open brackets, fixed in the code. The last two are checked before a query is parsed, because parsing a longer one is slow and a deeper one can overflow the parser. They're starting values, to adjust once real screens exist. In introspection, only `__type` can be renamed, and none of a type's lists can be inside another, because both make small queries give huge answers.
- **Backend:** Node with Hono, Zod for validation and Drizzle for PostgreSQL. Organized by feature, with logic kept separate from the HTTP layer: `packages/backend/src/health` is the example to follow. Migrations run when the server starts. It refuses a database with a migration that it doesn't know, from a newer version, and in development it only warns.
- **Other websites:** the server refuses requests from any origin except `PUBLIC_URL` and the desktop app's two fixed addresses, on every route. Requests without an origin, such as from scripts, are allowed unless they carry a cookie and use a method other than GET. So a GET route must never change anything. The one exception is that `GET /auth/session` and `/graphql` move the end of a session that's already in use: another website can cause that, but gains nothing from it. See `packages/backend/src/origins`.
- **Live updates:** GraphQL subscriptions over server-sent events. They say what changed, and the client refetches it. The server checks the session in the database before every update, and every 5 minutes for subscriptions that send nothing. If it ended, the client gets `NOT_SIGNED_IN` and goes to sign-in. After any other error or a lost connection, it reconnects. Subscriptions never renew a session. Publish updates with Yoga's `createPubSub` or `Repeater`, not a plain generator, which can't stop while it waits. See `packages/backend/src/graphql/live-sessions.ts`.
- **Development environment:** a Nix flake provides Node, pnpm, Rust and any other tool. Never install them on the machine or assume they're there. Run project commands inside the dev shell, through direnv or `nix develop -c <command>`. Docker is the exception: it runs PostgreSQL for development and tests, started with `pnpm db:start`. Self-hosters need only Docker, not Nix.
- **Tooling:** pnpm workspaces, Vitest and ESLint. No Prettier.
- **Browser tests:** Playwright, in `browser-tests/`, for what only shows in a real browser. Import `test` from `installation.ts`: it gives each test an empty database, a server and the built web UI. Chromium comes from the Nix flake and is never downloaded, so `@playwright/test` is pinned to the flake's version. For what browsers leave out on plain HTTP, such as the clipboard, set `hostname` to `sisyphus.test`.
- **Frontend:** React with Vite, as a single-page app. TanStack Router handles pages, with routes defined in code. GraphQL Code Generator types the queries: run `pnpm queries:generate` after changing a query or the schema. A small function of our own sends them, with no GraphQL client library.
- **Server address:** the app takes it as a prop when it starts, never from a build-time variable. The web version passes the page's own origin, and the desktop app will pass the address the person chose.
- **Pages and accounts:** every page needs an account, except setup, sign-in, `/invite` and `/reset`. The last two also open for someone who is signed in. Their token stays in the address until it's used, and never goes into the cache. The router asks the server where someone belongs before it shows a page, and sign-in leads back to the page they wanted, which `utils/return-address.ts` checks. When a request is refused with `NOT_SIGNED_IN`, the app asks who is signed in. If that has changed, it throws away the cache and every page, so everything in the cache belongs to one session. Signing out does the same, without a return address. Tabs of one browser share a session, so whatever signs someone in or out has to tell the other tabs: `startSession` and `endSession` in `utils/session.ts` do. When the server may have ended the session, `refreshSession` asks who is signed in and tells them that.
- **Desktop app:** Tauri, shipping its own copy of the web UI. App and server versions can differ, so the app checks compatibility on connect and says which one to update.
- **MCP:** the backend includes an MCP server in v1, offering the same everyday actions as REST.
- **Text:** descriptions and comments are stored as Markdown and edited in a rich editor.
- **Visibility:** every member sees every project.
- **Members page:** opened from the avatar menu, at `/members`. Everyone sees each person's name, email and role. Admins also see the open invites, can revoke them and can invite people: `/members?invite=true` opens the window for that. The menu next to each person creates, replaces and revokes their reset link, also the admin's own, and the row shows when it expires. Members' pages never ask for reset links. `OneTimeLink` shows a link that can't be seen again. Keep such a link out of the address and the cache, which also keeps what a mutation returns. The color of someone's initials comes from their email, so it's the same everywhere: use `Avatar`.
- **Project settings:** one scrolling page, without tabs. Only admins create projects and change their settings. The issue prefix locks once the project has issues. Projects can be archived but not deleted. Labels belong to a project, and can also be created from the label picker.
- **License:** AGPL-3.0-only. So the avatar menu and `CardLayout` show the version and a link to the source code, also to people who are signed out. The link comes from `server { sourceUrl }`, which `SOURCE_URL` sets for modified versions. If it can't be loaded, only that line is missing. Tests never open the real address: `installation.ts` sets another.
- **Offline:** the client keeps a local cache and shows edits instantly, but saving needs a connection to the server. No offline editing. TanStack Query holds the cache. See ADR-0002.
- **Accounts:** email and password. The first account becomes the admin and invites others by link, with no email server required. Forgotten passwords work the same way: an admin shares a reset link, and a command on the server covers a locked-out admin. If the server has SMTP settings, admins can also email these links from Sisyphus. Email stays optional, and copying the link always works. Invite links work once. Roles are admin and member. Agents and scripts use personal API tokens.
- **Sessions:** Better Auth hashes passwords and keeps sessions. Its router is never mounted: our own routes under `/auth` call it, so nothing it offers is public by accident. Its tables are part of our Drizzle schema. Sessions last 30 days, renew at most once a day, and are checked in the database on every request. Browsers get a cookie that scripts can't read, and the desktop app gets a token for the `Authorization` header. Both are signed with `AUTH_SECRET`, and a token copied from the database is refused. "Who am I" answers `{ "account": null }` when nobody is signed in, not an error. Sign-in looks at the stored password again after creating the session, because a reset may have replaced it. So anything that changes a password has to do that before it ends the sessions, in one transaction. `auth-http.ts` holds what every route under `/auth` needs. See `packages/backend/src/accounts`.
- **Sign-in limits:** 5 attempts per minute for each client address, and 10 failures per 15 minutes for each email, with or without an account. Both give the same `TOO_MANY_ATTEMPTS` error, so never add anything that tells them apart, such as a `Retry-After` header. The client address is the connection's, and `X-Forwarded-For` counts only when it comes from `TRUSTED_PROXIES`. It's never stored with the session. Better Auth limits addresses only in its `handler`, so `askLibrary` passes it a new request, and still nothing mounts it. See `packages/backend/src/accounts/sign-in-limits.ts`.
- **Invites:** only admins create, list and revoke them. An invite lasts 7 days by default and 30 at most, and used, revoked and expired ones are kept. Its link is `/invite#<token>`, because browsers never send what follows a `#`. Only a hash of the token is stored, so the link is shown once. `/auth/invite/check` and `/auth/invite/accept` take the token in the body. Accepting creates the account and uses up the invite in one transaction. An invite keeps working if the admin who made it loses the role or account. See `packages/backend/src/invites`.
- **Reset links:** only admins create, list and revoke them, for any account. A link is `/reset#<token>`, lasts 24 hours and is stored like an invite's. Creating one revokes the account's earlier ones. For a locked-out admin, `packages/backend/src/reset-links/create-reset-link.ts` prints one on the server, and never runs migrations. `/auth/reset-link/check` gives only the account's email, and `/auth/reset-link/use` sets the password, ends the account's sessions and clears its failed sign-ins, in one transaction. It signs nobody in. Sign-in then says that the password changed, because of the history entry's state, which a link can't set. Each address gets 10 attempts per minute across both, counted apart from sign-in. Creating a link is logged with account IDs, never with the link. See `packages/backend/src/reset-links`.
- **Personal settings:** one scrolling page, opened from the avatar menu, at `/settings`, where people change their own name, email, password and picture. Changing the email or password asks for the current password and cancels their reset link, and a new password signs out their other devices. A wrong current password counts towards the sign-in limit for the email. Lock in this order: account, reset link, credential. End sessions only once the credential is locked, because sign-in relies on it. See `packages/backend/src/personal-settings`. In the frontend, whatever changes the name or email of whoever is signed in calls `updateAccount` in `utils/session.ts`, which shows it in every tab without starting a new session. Pages read the account with `useAccount`, so they follow such changes. Windows that ask for the current password use `ChangeWindow`, which makes the cache forget the passwords once it closes. Personal API tokens are a section of this page. Pictures come with attachments, in step 3 of the build order. Until then, and for anyone without one, colored initials are shown.
- **GitHub integration:** the last v1 step. Link PRs to issues by the ID in the branch name or title, show PR status on the issue, and move the issue when a PR opens or merges. No sync with GitHub Issues. Must also work by polling, for servers GitHub can't reach.
- **Self-hosting:** one Docker Compose file with the app and PostgreSQL. Attachments go on local disk by default. No other required services. `compose.yml` is for running Sisyphus and `compose.dev.yml` for development, with different project names so that they never share data. By default only the machine itself can reach it. The guide is `docs/self-hosting.md`, in simple English for people new to servers. HTTPS comes from Caddy, in a `compose.override.yml` that the guide gives people to paste. It has a fixed address, for `TRUSTED_PROXIES`. Never suggest trusting Docker's gateway.
- **Production image:** the backend also serves the built web UI, from `WEB_UI_FOLDER`. Every address outside the API gets the page. Its security policy blocks inline scripts and styles, and the browser tests fail if it blocks anything. The image keeps the workspace's folders instead of using `pnpm deploy`, because Node doesn't run TypeScript in `node_modules`. It uses a newer pnpm than development, for a security fix. The build makes files from the repository readable with `chmod`, because they can be private to whoever cloned it. Not with `COPY --chmod`, which breaks folders on Docker 28.0. Run `pnpm test:image` after changing the `Dockerfile`, `compose.yml` or the guide: it runs the guide's `bash`, `yaml` and `env` blocks as they are, in a copy with names of its own.
- **Releases:** `pnpm release` makes a commit and a `v` tag, and pushing them starts `release.yml`. The version is only in `packages/backend/package.json`, and only a tag says that it was released. The workflow tests an image on x86 and on ARM, then publishes those exact files to `ghcr.io` without building again. A published version is never replaced, so on any registry error except "not found", it stops. `latest` and `0.2` only move to newer stable versions, so each publishing job works out the tags again. Only those jobs may write anything.
- **Email:** optional, through the `SMTP_` settings that `.env.example` explains. Incomplete ones stop the server, but an unreachable mail server is only a warning. Connections are always encrypted and the certificate is checked, unless `SMTP_ENCRYPTION` is `off`. Sending gives up after 15 seconds. The mailer's errors leave out the login, the recipient and any link, so log those and never the library's own. The mailer checks every address with Zod, because the library misreads some, also inside an address object. Tests use the fake mail server in `packages/backend/src/testing/mail-server.ts`. See `packages/backend/src/email`.
- **Emailing links:** only admins email an invite or reset link, by sending its token back. An invite goes to any address, which is never stored or logged, and a reset link only to its account's own. Each link is emailed once, and `link_email` keeps track. A failed email can be tried again and doesn't count towards the limit of 20 an hour for each admin. Nothing stays locked while the mail server answers. Lock the account before the link, as changing an email or password does. Send through the mailer's `track`, so that the database stays open until the outcome is saved. See `packages/backend/src/email/link-emails.ts`. In the frontend, `OneTimeLink` shows the field for this only if the server can send email, and `EmailLink` keeps the token and the address out of the cache. Browser tests turn email on with `mailSettings`.
- **Not in v1:** inbox, timeline, chat, calendar, video, time tracking, cycles, components, private projects, single sign-on, light theme, Linear importer.

## Build order

1. Nix flake, monorepo, checks, Docker Compose and sign-in
2. Projects and issues, with list and kanban views
3. Comments, attachments, labels, milestones, sub-issues and blocking relations
4. Filters, search, templates and live updates
5. Desktop app
6. Personal API tokens, REST API and MCP server (Sisyphus can replace Linear from here)
7. GitHub integration

## Repo layout

- `packages/frontend/`: web UI
- `packages/backend/`: server and API
- `packages/shared/`: types and validation used by the others. It has no build step: they import its TypeScript source.
- `packages/app/`: Tauri desktop app. Planned, not created yet.
- `browser-tests/`: tests of the whole app in a real browser

### Frontend folders

Follow this in every PR that touches `packages/frontend/`:

- `src/pages/`: one folder per page, such as `pages/Home/`.
- `src/components/`: one folder per component, such as `components/Sidebar/`. Components that only one page or feature uses go in a folder named after it: one that only the Project page uses goes in `components/Project/`, in its own folder. Move it out once something else needs it.
- `src/utils/`: code that isn't a component, such as `utils/api.ts`, which talks to the backend.
- `src/testing/`: helpers that several tests share.
- `src/graphql/`: generated query code. Never edit it by hand.
- `eslint-rules/`: our own lint rules, next to `src/` rather than in it.

A page's or component's folder holds everything that belongs to it: the `.tsx` file, its test, and a `.scss` file if it needs one. Style with Tailwind classes, and use `.scss` only for what they can't do well. Folders and files are named after the component, as in `Sidebar/Sidebar.tsx` and `Sidebar/Sidebar.test.tsx`. Name a folder after what it holds, so that nobody has to open it to find out.

## UI direction

The interface should help people focus on one project at a time. Prototypes: https://claude.ai/artifact/SEz8hgp6Zj2QXRTFxqR6u4 (round 2 is the chosen direction), also in Figma: https://www.figma.com/design/e3t7OAup2FuoePbQTQHmiQ/Sisyphus.

- **Navigation:** along the top, with no sidebar. A menu on the project name switches projects and holds the views that span all of them.
- **Issues:** every project has a list view and a board view, with a switch between them. In both, an issue opens in a panel on the right. On the board, the columns keep their width and slide left only when the panel would cover the opened card. Columns must not fold. The panel can expand into a large window over the dimmed view, not a full-screen page.
- **Order of issues:** set by hand, with one order per project that everyone shares, on the board and in the list. New issues, and ones whose status changes through the picker, go to the top of their status.
- **Columns:** every status always has one, including canceled ones and ones without issues. Columns have the same width on every screen, and the board scrolls sideways when they don't fit. Each column scrolls on its own, below its header.
- **Canceled issues:** a line goes through their title wherever it's listed, because any status can have any color. They don't count toward the progress of a milestone or of sub-issues. Opening one shows the reason, if it has one, and a button to reopen it.
- **Keyboard:** the arrow keys, J and K move the focus, and Enter opens the focused issue. An open issue stays open until then, and Escape closes it. Space lifts an issue to move it, and nothing is saved until it's dropped.
- **Look:** near-black and quiet. Glowing, dark-centered gradients mark status and the open issue, and nothing else competes with them. Counts use a dot-matrix typeface. Milestone progress is a boulder on a hill.
- **Status colors:** each status takes a color from a small set palette, with a default for each status category. No custom colors.
- **Behavior:** Linear is the reference for density and keyboard-first use. Don't copy its logo, name or assets, and use the terms in `CONTEXT.md` rather than Linear's.

Tailwind with Radix primitives and our own components on top. Radix comes as the `radix-ui` package. Give its menus `modal={false}`, because modal ones add a style that the server's security policy blocks. Its dialog adds one too, so windows use our own `SmallWindow`, built on the browser's `<dialog>`. Dark theme only in v1, with colors defined so that a light theme can follow: `packages/frontend/src/styles.css` names them by purpose. Components never use color values directly, and `pnpm lint` rejects them. Throwaway prototypes come before the real UI.

## Agent skills

### Issue tracker

Issues live in Linear, team Sisyphus (`SIS`), via the Linear MCP. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage roles, plus the `bug` and `enhancement` categories. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `CONTEXT.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

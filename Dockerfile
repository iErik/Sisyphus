# Builds Sisyphus for production. compose.yml runs it.

FROM node:24-trixie-slim AS packages
# Not the version in package.json: npm's 12.9.0 has CVE-2026-145650, and only the one from Nix is
# patched. Once Nix has 12.10 or later, use the same version here and delete the first line.
ENV PNPM_CONFIG_PM_ON_FAIL=ignore
RUN npm install --global pnpm@12.30.1
WORKDIR /app
# `--chmod`, here and below, because files can be private to whoever cloned the repository. The server
# runs as another user, who couldn't read them.
COPY --chmod=u=rwX,go=rX package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chmod=u=rwX,go=rX packages/backend/package.json packages/backend/
COPY --chmod=u=rwX,go=rX packages/frontend/package.json packages/frontend/
COPY --chmod=u=rwX,go=rX packages/shared/package.json packages/shared/

FROM packages AS web-ui
RUN pnpm install --frozen-lockfile
COPY packages packages
RUN pnpm --filter @sisyphus/frontend build

# Keeps the workspace's folders. `pnpm deploy` would copy packages/shared into node_modules, where Node
# doesn't run TypeScript.
FROM packages AS server-packages
RUN pnpm install --frozen-lockfile --prod --filter @sisyphus/backend...

# Takes only Node itself, because the node image also has npm, Yarn and Corepack.
FROM debian:trixie-slim
COPY --from=packages /usr/local/bin/node /usr/local/bin/
RUN useradd --uid 1000 --user-group --no-create-home sisyphus
WORKDIR /app
COPY --chmod=u=rwX,go=rX LICENSE ./
COPY --from=server-packages /app ./
COPY --chmod=u=rwX,go=rX packages/shared packages/shared
COPY --chmod=u=rwX,go=rX packages/backend packages/backend
COPY --chmod=u=rwX,go=rX --from=web-ui /app/packages/frontend/dist packages/frontend/dist
# A new volume belongs to whoever owns the folder it covers.
RUN install --directory --owner=sisyphus --group=sisyphus /data/attachments
ENV NODE_ENV=production WEB_UI_FOLDER=/app/packages/frontend/dist
USER sisyphus
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=1s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health').then(({ ok }) => process.exit(ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "packages/backend/src/index.ts"]

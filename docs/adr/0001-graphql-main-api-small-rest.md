# GraphQL as the main API, with a small REST API

GraphQL is the complete public API, and the frontend uses it with no private endpoints, so that a separate client such as a native app can do everything the web UI does. It suits boards and issue pages, which pull together a lot of related data. REST covers only everyday issue actions for scripts and simple automations, and an MCP server offers the same actions to agents.

## Considered Options

- **REST only, with an OpenAPI spec:** less work, but every screen needs endpoints shaped for it.
- **Two complete APIs:** rejected because every feature would be built, tested and documented twice.

## Consequences

- GraphQL, REST and MCP all call the same feature code. Rules never live in a resolver or route.
- REST and MCP grow only when a script or agent needs something.
- Sign-in, file transfer and GitHub webhooks use plain HTTP endpoints, because they fit GraphQL poorly.
- Database lookups are batched from the start, and query depth and cost are limited.

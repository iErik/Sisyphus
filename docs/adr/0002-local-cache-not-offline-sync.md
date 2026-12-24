# A local cache instead of offline sync

Clients keep a cache on the device and show edits immediately, but an edit is saved only when the server accepts it, and is undone if the server rejects it. We chose this over full offline editing because resolving conflicting changes would affect every feature and make other clients much harder to write. Offline editing would be hard to add later, and we accept that.

## Consequences

- When the server is unreachable, clients can show cached data but can't save changes.
- Live updates only say what changed, and the client refetches it. The server stays the single source of truth.

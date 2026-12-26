/** What tells us the client's address. Only `connection` can be believed as it is. */
export interface ClientAddressSource {
  /** The address at the other end. Unknown if the client has already left. */
  connection: string | undefined;
  /** The `X-Forwarded-For` header, which anyone can send. */
  forwardedFor: string | undefined;
}

/**
 * Lists the addresses a request came through, the closest one last, in the form of an
 * `X-Forwarded-For` header. The library reads it from the end, skips the trusted proxies, and takes
 * the first other address as the client's.
 *
 * Anyone can send an `X-Forwarded-For` header, so it's left out unless there are trusted proxies.
 * Even then it only counts if the connection itself comes from one, because that comes last.
 */
export function listClientAddresses(
  { connection, forwardedFor }: ClientAddressSource,
  trustedProxies: string[],
): string {
  // Without it, nothing vouches for the header.
  if (!connection) return '';
  // Local IPv6 addresses can end in the name of a network card, which the library doesn't accept.
  const address = connection.replace(/%.*/, '');
  return trustedProxies.length > 0 && forwardedFor ? `${forwardedFor}, ${address}` : address;
}

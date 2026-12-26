/**
 * Lists the addresses a request came through, the closest one last, in the form of an
 * `X-Forwarded-For` header. The library reads it from the end, skips the trusted proxies, and takes
 * the first other address as the client's.
 *
 * Anyone can send an `X-Forwarded-For` header, so it's left out unless there are trusted proxies.
 * Even then it only counts if the connection itself comes from one, because that comes last.
 */
export function listClientAddresses(
  connection: string | undefined,
  forwardedFor: string | undefined,
  trustedProxies: string[],
): string {
  // Unknown if the client has already left. Without it, nothing vouches for the header.
  if (!connection) return '';
  // Local IPv6 addresses can end in the name of a network card, which the library doesn't accept.
  const address = connection.replace(/%.*/, '');
  return trustedProxies.length > 0 && forwardedFor ? `${forwardedFor}, ${address}` : address;
}

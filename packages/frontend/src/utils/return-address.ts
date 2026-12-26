// Only used to see whether an address leaves this website, so any website will do.
const HERE = 'https://sisyphus.invalid';
// Two slashes at the start, of either kind, make the rest the address of another website. Browsers
// drop control characters such as tabs, so those can hide the second slash.
const UNSAFE = /^\/[/\\]|\p{Cc}/u;

/**
 * Where to go after signing in. It comes from the address bar, so anyone can put one in a link.
 * Anything that isn't a page behind the sign-in page becomes the start page.
 */
export function readReturnAddress(address: unknown): string {
  if (typeof address !== 'string' || !address.startsWith('/') || UNSAFE.test(address)) return '/';
  try {
    const { origin, pathname, search } = new URL(address, HERE);
    const path = decodeURIComponent(pathname);
    // `/.//evil.example` is on this website, but its path alone is the address of another one.
    const leavesWebsite = origin !== HERE || UNSAFE.test(path);
    const isBeforeSignIn = /^\/(sign-in|setup)\/*$/i.test(path);
    return leavesWebsite || isBeforeSignIn ? '/' : pathname + search;
  } catch {
    // Not an address, such as one with a `%` that doesn't encode anything.
    return '/';
  }
}

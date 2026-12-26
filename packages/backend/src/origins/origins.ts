import type { Config } from '../config/config.ts';

/**
 * Where the desktop app's pages come from: the first on macOS and Linux, the second on Windows.
 * Tauri sets them, and turning on its `useHttpsScheme` option would change the second.
 */
export const DESKTOP_ORIGINS = ['tauri://localhost', 'http://tauri.localhost'];

const READING_METHODS = ['GET', 'HEAD', 'OPTIONS'];

/** The addresses where people open Sisyphus in a browser. */
export function browserOrigins(config: Pick<Config, 'publicUrl' | 'port' | 'isDevelopment'>): string[] {
  if (!config.isDevelopment) return [config.publicUrl];
  // The query editor is on the backend's own address, while `PUBLIC_URL` is the frontend's.
  return [config.publicUrl, new URL(`http://localhost:${config.port.toString()}`).origin];
}

export interface RequestSource {
  method: string;
  /** The site that sent the request, if the browser said so. */
  origin: string | undefined;
  hasCookie: boolean;
}

/**
 * Whether to answer a request, given where it comes from. Browsers let any website send requests
 * here with the person's cookies, so without this check a website could act in their name.
 */
export function isAllowedSource(source: RequestSource, allowedOrigins: string[]): boolean {
  if (source.origin !== undefined) return allowedOrigins.includes(source.origin);
  // Browsers leave the origin out when they open a page, and scripts and health checks never send
  // it. Reading is safe, as other websites can't see the answer, so a GET route must never change
  // anything. Other methods are safe without a cookie, because then there's no session to misuse.
  return READING_METHODS.includes(source.method) || !source.hasCookie;
}

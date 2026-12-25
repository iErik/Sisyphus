/**
 * A problem that a client can expect and act on, such as something that doesn't exist. Clients get
 * its code and message. Any other error is logged, and clients only learn that something went wrong.
 *
 * Feature code throws it without knowing which API the request came through.
 */
export class ExpectedError extends Error {
  /** Identifies the kind of problem, such as `NOT_FOUND`. Clients rely on it, so never change it. */
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ExpectedError';
    this.code = code;
  }
}

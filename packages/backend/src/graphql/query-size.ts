import { Lexer, Source, TokenKind } from 'graphql';
import type { Plugin } from 'graphql-yoga';
import { ExpectedError } from '../errors.ts';
import { QUERY_LIMITS } from './builder.ts';

const OPENING: TokenKind[] = [TokenKind.BRACE_L, TokenKind.PAREN_L, TokenKind.BRACKET_L];
const CLOSING: TokenKind[] = [TokenKind.BRACE_R, TokenKind.PAREN_R, TokenKind.BRACKET_R];

/**
 * Refuses queries that would keep the server busy for too long, or that are nested too deeply for the
 * parser. Every query comes through here before Yoga parses it or looks for it in its cache.
 */
export const limitQuerySize: Plugin = {
  onParse: ({ params }) => {
    // Yoga's types leave this open.
    const { source } = params as { source: string | Source };
    checkQuerySize(typeof source === 'string' ? new Source(source) : source);
  },
};

/** Stops at the first limit that is passed, so the rest of a long query costs nothing. */
function checkQuerySize(source: Source): void {
  const lexer = new Lexer(source);
  let tokens = 0;
  let brackets = 0;
  for (let kind = nextKind(lexer); kind && kind !== TokenKind.EOF; kind = nextKind(lexer)) {
    tokens += 1;
    if (OPENING.includes(kind)) brackets += 1;
    if (CLOSING.includes(kind)) brackets = Math.max(0, brackets - 1);
    if (tokens > QUERY_LIMITS.tokens) throw tooLarge('words and symbols', QUERY_LIMITS.tokens);
    if (brackets > QUERY_LIMITS.brackets) throw tooLarge('levels of brackets', QUERY_LIMITS.brackets);
  }
}

/** Gives nothing at a mistake. The parser reports it, or an earlier one that only it can see. */
function nextKind(lexer: Lexer): TokenKind | undefined {
  try {
    return lexer.advance().kind;
  } catch {
    return undefined;
  }
}

function tooLarge(what: string, limit: number): ExpectedError {
  return new ExpectedError('QUERY_TOO_LARGE', `The query has too many ${what}. The limit is ${limit.toString()}.`);
}

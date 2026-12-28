import SchemaBuilder from '@pothos/core';
import ComplexityPlugin from '@pothos/plugin-complexity';
import DataloaderPlugin from '@pothos/plugin-dataloader';
import { GraphQLError } from 'graphql';
import { z } from 'zod';
import type { Account } from '../accounts/accounts.ts';
import type { Session } from '../accounts/sessions.ts';
import type { Database } from '../database/database.ts';
import type { Mailer } from '../email/mailer.ts';
import { ExpectedError } from '../errors.ts';

/** What every resolver gets, besides its arguments. */
export interface Context {
  database: Database;
  /** Where people open Sisyphus in a browser, for making links. */
  publicUrl: string;
  /** Missing when the server has no settings for email. */
  mailer: Mailer | undefined;
  /** Where the source code of this server is. Missing when nobody changed it. */
  sourceUrl: string | undefined;
  /** Who sent the request. Not looked up when everything in the request is public. */
  account: Account | undefined;
  /** The session that the request came with, for when people change their own account. */
  session: Session | undefined;
  /** For counting wrong passwords without storing emails. */
  authSecret: string;
}

/**
 * The most that one query may ask for. A field costs 1, and everything inside a list costs 10 times
 * as much. The cost limit is also the most fields a query can have, which `field-limit.ts` checks.
 *
 * Tokens are words and symbols. A text counts as one, however long it is. `brackets` is how many can be
 * open at the same time. `query-size.ts` checks both before the query is parsed.
 */
export const QUERY_LIMITS = { depth: 10, complexity: 1000, tokens: 10_000, brackets: 100 };

export function createBuilder() {
  const builder = new SchemaBuilder<{
    Context: Context;
    DefaultFieldNullability: false;
    Scalars: { DateTime: { Input: Date; Output: Date } };
  }>({
    plugins: [ComplexityPlugin, DataloaderPlugin],
    complexity: {
      limit: { depth: QUERY_LIMITS.depth, complexity: QUERY_LIMITS.complexity },
      complexityError: (_, { depth, complexity }) =>
        new ExpectedError(
          'QUERY_TOO_LARGE',
          `The query has a depth of ${depth.toString()} and a cost of ${complexity.toString()}. ` +
            `The limits are ${QUERY_LIMITS.depth.toString()} and ${QUERY_LIMITS.complexity.toString()}.`,
        ),
    },
    // A field is always there unless it says otherwise, which spares clients needless checks.
    defaultFieldNullability: false,
  });
  builder.scalarType('DateTime', {
    description: 'A moment in ISO 8601, with a time zone, such as 2027-01-31T12:00:00Z.',
    serialize: (date) => date.toISOString(),
    parseValue: (value) => {
      const result = z.iso.datetime({ offset: true }).safeParse(value);
      if (result.success) return new Date(result.data);
      throw new GraphQLError('A date must have a time and a time zone, such as 2027-01-31T12:00:00Z.');
    },
  });
  return builder;
}

/** Defines the public API. Each feature adds its own types to it. */
export const builder = createBuilder();

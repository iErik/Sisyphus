import SchemaBuilder from '@pothos/core';
import ComplexityPlugin from '@pothos/plugin-complexity';
import DataloaderPlugin from '@pothos/plugin-dataloader';
import type { Database } from '../database/database.ts';

/** What every resolver gets, besides its arguments. */
export interface Context {
  database: Database;
}

/**
 * The most that one query may ask for. A field costs 1, and everything inside a list costs 10 times
 * as much. The cost also bounds how many fields a query can have, so that needs no limit of its own.
 */
export const QUERY_LIMITS = { depth: 10, complexity: 1000 };

export function createBuilder() {
  return new SchemaBuilder<{ Context: Context; DefaultFieldNullability: false }>({
    plugins: [ComplexityPlugin, DataloaderPlugin],
    complexity: { limit: QUERY_LIMITS },
    // A field is always there unless it says otherwise, which spares clients needless checks.
    defaultFieldNullability: false,
  });
}

/** Defines the public API. Each feature adds its own types to it. */
export const builder = createBuilder();

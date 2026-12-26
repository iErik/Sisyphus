import { z } from 'zod';
import { ExpectedError } from './errors.ts';

/** Reads the input, or explains the rule of every field that breaks one. */
export function readInput<T>(schema: z.core.$ZodType<T>, rules: Record<string, string>, input: unknown): T {
  const result = z.safeParse(schema, input);
  if (result.success) return result.data;
  const wrong = new Set(result.error.issues.map(({ path }) => path[0]));
  const broken = Object.entries(rules).filter(([field]) => wrong.has(undefined) || wrong.has(field));
  throw new ExpectedError('INVALID_INPUT', broken.map(([, rule]) => rule).join(' '));
}

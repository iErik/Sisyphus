import { z } from 'zod';

/** Docker Compose passes a setting that nobody filled in as an empty text, so that counts as not set. */
export const optional = z
  .string()
  .optional()
  .transform((value) => value || undefined);

/** A setting that can be left out, and otherwise has to be valid. */
export const setting = (isValid: (value: string) => boolean, message: string) =>
  optional.refine((value) => value === undefined || isValid(value), message);

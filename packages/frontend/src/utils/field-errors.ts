/** What is wrong with each field of a form, if anything. */
export type FieldErrors<Details> = Partial<Record<keyof Details, string | undefined>>;

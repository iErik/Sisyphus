import { GraphQLError } from 'graphql';
import { inArray, sql } from 'drizzle-orm';
import { integer, pgTable } from 'drizzle-orm/pg-core';
import { createBuilder } from '../graphql/builder.ts';
import { ExpectedError } from '../errors.ts';

export const SAMPLE_TABLES = `
  create table boulder (id int primary key, hill_id int not null);
  create table hill (id int primary key, height int not null);
  insert into hill select n, n * 100 from generate_series(1, 50) n;
  insert into boulder select n, n from generate_series(1, 50) n;
`;

const boulders = pgTable('boulder', { id: integer().primaryKey(), hillId: integer('hill_id').notNull() });
const hills = pgTable('hill', { id: integer().primaryKey(), height: integer().notNull() });

/** A schema that shows what the public one can't yet: related records, errors and live updates. */
export function createSampleSchema() {
  const builder = createBuilder();
  const activity = { opened: 0, closed: 0 };
  const mutations = { run: 0 };

  const Hill = builder.loadableObject('Hill', {
    load: (ids: number[], { database }) =>
      database.select().from(hills).where(inArray(hills.id, ids)),
    toKey: (hill) => hill.id,
    sort: true,
    fields: (t) => ({ height: t.exposeInt('height') }),
  });
  const Boulder = builder.objectRef<typeof boulders.$inferSelect>('Boulder');
  Boulder.implement({
    fields: (t) => ({
      id: t.exposeInt('id'),
      hill: t.field({ type: Hill, resolve: (boulder) => boulder.hillId }),
      self: t.field({ type: Boulder, resolve: (boulder) => boulder }),
      neighbors: t.field({ type: [Boulder], resolve: () => [] }),
    }),
  });

  builder.queryType({
    fields: (t) => ({
      boulders: t.field({
        type: [Boulder],
        args: { count: t.arg.int({ required: true }) },
        resolve: (_, { count }, { database }) => database.select().from(boulders).limit(count),
      }),
      missing: t.int({
        resolve: () => {
          throw new ExpectedError('NOT_FOUND', 'There is no such boulder');
        },
      }),
      broken: t.int({
        resolve: () => {
          throw new Error('The password is hunter2');
        },
      }),
      failedQuery: t.int({
        resolve: async (_, __, { database }) => {
          await database.execute(sql`select * from missing where secret = ${'hunter2'}`);
          return 1;
        },
      }),
      // Libraries throw these, with or without a path.
      brokenLibrary: t.int({
        args: { path: t.arg.boolean({ required: true }) },
        resolve: (_, { path }) => {
          throw new GraphQLError('The password is hunter2', path ? { path: ['elsewhere'] } : {});
        },
      }),
    }),
  });

  builder.mutationType({
    fields: (t) => ({ push: t.int({ resolve: () => (mutations.run += 1) }) }),
  });

  builder.subscriptionType({
    fields: (t) => ({
      pushes: t.int({
        subscribe: async function* () {
          activity.opened += 1;
          try {
            for (let push = 1; ; push += 1) {
              yield push;
              await new Promise((resolve) => setTimeout(resolve, 100));
            }
          } finally {
            activity.closed += 1;
          }
        },
        resolve: (push: number) => push,
      }),
    }),
  });

  return { schema: builder.toSchema(), activity, mutations };
}

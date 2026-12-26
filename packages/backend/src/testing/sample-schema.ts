import { GraphQLError } from 'graphql';
import { Repeater } from 'graphql-yoga';
import { inArray, sql } from 'drizzle-orm';
import { integer, pgTable } from 'drizzle-orm/pg-core';
import { FOR_ACCOUNTS, FOR_ANYONE } from '../graphql/access.ts';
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
  /** Everyone who is subscribed to `news`. */
  const newsListeners = new Set<(news: number) => unknown>();

  const Hill = builder.loadableObject('Hill', {
    load: (ids: number[], { database }) =>
      database.select().from(hills).where(inArray(hills.id, ids)),
    toKey: (hill) => hill.id,
    sort: true,
    fields: (t) => ({ height: t.exposeInt('height', { extensions: FOR_ANYONE }) }),
  });
  const Boulder = builder.objectRef<typeof boulders.$inferSelect>('Boulder');
  Boulder.implement({
    fields: (t) => ({
      id: t.exposeInt('id', { extensions: FOR_ANYONE }),
      secret: t.exposeInt('id'),
      hill: t.field({ extensions: FOR_ANYONE, type: Hill, resolve: (boulder) => boulder.hillId }),
      self: t.field({ extensions: FOR_ANYONE, type: Boulder, resolve: (boulder) => boulder }),
      neighbors: t.field({ extensions: FOR_ANYONE, type: [Boulder], resolve: () => [] }),
    }),
  });

  builder.queryType({
    fields: (t) => ({
      boulders: t.field({
        extensions: FOR_ANYONE,
        type: [Boulder],
        args: { count: t.arg.int({ required: true }) },
        resolve: (_, { count }, { database }) => database.select().from(boulders).limit(count),
      }),
      mine: t.string({
        extensions: FOR_ACCOUNTS,
        resolve: (_, __, { account }) => account?.email ?? '',
      }),
      undecided: t.int({ resolve: () => 1 }),
      missing: t.int({
        extensions: FOR_ANYONE,
        resolve: () => {
          throw new ExpectedError('NOT_FOUND', 'There is no such boulder');
        },
      }),
      broken: t.int({
        extensions: FOR_ANYONE,
        resolve: () => {
          throw new Error('The password is hunter2');
        },
      }),
      failedQuery: t.int({
        extensions: FOR_ANYONE,
        resolve: async (_, __, { database }) => {
          await database.execute(sql`select * from missing where secret = ${'hunter2'}`);
          return 1;
        },
      }),
      // Libraries throw these, with or without a path.
      brokenLibrary: t.int({
        extensions: FOR_ANYONE,
        args: { path: t.arg.boolean({ required: true }) },
        resolve: (_, { path }) => {
          throw new GraphQLError('The password is hunter2', path ? { path: ['elsewhere'] } : {});
        },
      }),
    }),
  });

  builder.mutationType({
    fields: (t) => ({
      pushAsAccount: t.int({ extensions: FOR_ACCOUNTS, resolve: () => (mutations.run += 1) }),
      push: t.int({ extensions: FOR_ANYONE, resolve: () => (mutations.run += 1) }),
    }),
  });

  const push = async function* () {
    activity.opened += 1;
    try {
      for (let count = 1; ; count += 1) {
        yield count;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    } finally {
      activity.closed += 1;
    }
  };
  builder.subscriptionType({
    fields: (t) => ({
      pushesForAccounts: t.int({
        extensions: FOR_ACCOUNTS,
        subscribe: push,
        resolve: (count: number) => count,
      }),
      // Sends only what a test passes to `newsListeners`.
      news: t.int({
        extensions: FOR_ACCOUNTS,
        subscribe: () =>
          new Repeater<number>(async (send, stop) => {
            newsListeners.add(send);
            await stop;
            newsListeners.delete(send);
          }),
        resolve: (news: number) => news,
      }),
      pushes: t.int({
        extensions: FOR_ANYONE,
        subscribe: push,
        resolve: (count: number) => count,
      }),
    }),
  });

  return { schema: builder.toSchema(), activity, mutations, newsListeners };
}

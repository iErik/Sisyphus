import DataLoader from 'dataloader';
import type { ExecutionResult, GraphQLError } from 'graphql';
import { notSignedIn } from '../accounts/permissions.ts';
import { findOpenSessions } from '../accounts/sessions.ts';
import type { Database } from '../database/database.ts';
import { describeError } from '../database/describe-error.ts';

/** The longest that a silent subscription stays open after its session ended. */
export const SILENT_CHECK_MS = 5 * 60 * 1000;

const DONE = { done: true, value: undefined } as const;

/**
 * Gives a function that ends a subscription's results when its session ends. Every update waits for a
 * look in the database, and a timer checks all subscriptions, for those that send nothing.
 */
export function createSessionGuard(
  database: Database,
  toClientError: (error: unknown) => GraphQLError,
) {
  // Gives the answer that ends a subscription, or nothing while its session is open. Checks made at
  // the same moment share one query.
  const refusals = new DataLoader<string, ExecutionResult | undefined>(
    async (sessionIds) => {
      try {
        const open = await findOpenSessions(database, sessionIds);
        const refusal = { errors: [toClientError(notSignedIn())] };
        return sessionIds.map((id) => (open.has(id) ? undefined : refusal));
      } catch (error) {
        const refusal = { errors: [toClientError(error)] };
        return sessionIds.map(() => refusal);
      }
    },
    // An earlier answer says nothing about the session now.
    { cache: false },
  );

  const checks = new Set<() => Promise<void>>();
  let timer: NodeJS.Timeout | undefined;
  const startChecking = (check: () => Promise<void>) => {
    checks.add(check);
    timer ??= setInterval(() => {
      for (const each of checks) void each();
    }, SILENT_CHECK_MS);
  };
  const stopChecking = (check: () => Promise<void>) => {
    checks.delete(check);
    if (checks.size > 0) return;
    clearInterval(timer);
    timer = undefined;
  };

  // Not a generator, because that couldn't end while it waits for the next update.
  return (results: AsyncIterable<ExecutionResult>, sessionId: string) => {
    const source = results[Symbol.asyncIterator]();
    let ending: Promise<void> | undefined;
    let refusal: ExecutionResult | undefined;
    let stopWaiting = () => {};

    const cleanUp = async () => {
      stopChecking(check);
      stopWaiting();
      await source.return?.();
    };
    // Cleans up once, and everyone who asks waits for that.
    const end = () => (ending ??= cleanUp());
    const check = async () => {
      const found = await refusals.load(sessionId);
      if (!found || ending) return;
      refusal = found;
      // Doesn't wait, because a generator only ends at its next update.
      end().catch((error: unknown) => {
        console.error('Ending a subscription failed:', describeError(error));
      });
    };
    /** Gives the next update once it's checked, or nothing if the subscription ended in the meantime. */
    const waitForUpdate = async () => {
      const update = await new Promise<IteratorResult<ExecutionResult> | undefined>((resolve, reject) => {
        // A new promise each time. One for the whole subscription would keep every update in memory.
        stopWaiting = () => {
          resolve(undefined);
        };
        source.next().then(resolve, reject);
      });
      if (!update) return undefined;
      if (update.done) await end();
      else await check();
      return ending && !update.done ? undefined : update;
    };

    const guarded: AsyncIterableIterator<ExecutionResult> = {
      [Symbol.asyncIterator]: () => guarded,
      next: async () => {
        if (!ending) {
          startChecking(check);
          try {
            const update = await waitForUpdate();
            if (update) return update;
          } catch (error) {
            await end();
            throw error;
          }
        }
        // Sent once, as the last thing.
        const last = refusal;
        refusal = undefined;
        return last ? { done: false, value: last } : DONE;
      },
      return: async () => {
        await end();
        return DONE;
      },
    };
    return guarded;
  };
}

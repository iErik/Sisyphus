import type { Mock } from 'vitest';
import { readQuery } from './open-app.tsx';

export type Answer = object | Promise<object>;

/** The answer to a request that stays on its way. */
export const NEVER = new Promise<object>(() => undefined);

const EMPTY: Record<string, Answer | undefined> = {
  Accounts: { data: { accounts: [] } },
  Invites: { data: { invites: [] } },
  ResetLinks: { data: { resetLinks: [] } },
  CanEmailLinks: { data: { canEmailLinks: false } },
};

/** Answers what the members page asks. Lists that `findAnswer` has no answer for are empty. */
export function answerMembersPage(
  fetchMock: Mock<typeof fetch>,
  findAnswer: (name: string, variables: object) => Answer | undefined,
) {
  fetchMock.mockImplementation(async (_, init) => {
    const { name, variables } = readQuery(init);
    return Response.json(await Promise.resolve(findAnswer(name, variables) ?? EMPTY[name]));
  });
}

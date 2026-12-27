import { useQuery } from '@tanstack/react-query';
import type { Role } from '../../../graphql/graphql.ts';
import { graphql } from '../../../graphql/index.ts';
import { useApi } from '../../../utils/api.ts';
import type { Account } from '../../../utils/session.ts';
import { Avatar } from '../../Avatar/Avatar.tsx';
import { LoadStatus } from '../../LoadStatus/LoadStatus.tsx';
import { MembersSection } from '../MembersSection/MembersSection.tsx';

const Accounts = graphql(`
  query Accounts {
    accounts {
      name
      email
      role
    }
  }
`);

const ROLE_NAMES: Record<Role, string> = { ADMIN: 'Admin', MEMBER: 'Member' };

/** Everyone with an account. `you` is whoever is signed in. */
export function PeopleList({ you }: { you: Account }) {
  const api = useApi();
  const people = useQuery({
    queryKey: ['accounts'],
    queryFn: ({ signal }) => api.query(Accounts, {}, signal),
  });
  return (
    <MembersSection title="People" description="Everyone here can see every project.">
      <LoadStatus query={people} loading="Loading people…" />
      {people.data && (
        <ul className="grid grid-cols-1 gap-5.5">
          {people.data.accounts.map((account) => (
            <li key={account.email} className="flex min-h-10 items-center gap-3">
              <Avatar account={account} size={30} />
              <div className="min-w-0 flex-1">
                <p className="flex">
                  <span className="truncate">{account.name}</span>
                  {/* Never cut off, however long the name is. */}
                  {account.email === you.email && <span className="whitespace-pre"> (you)</span>}
                </p>
                <p className="truncate text-xs text-muted">{account.email}</p>
              </div>
              <span className="text-xs text-muted">{ROLE_NAMES[account.role]}</span>
            </li>
          ))}
        </ul>
      )}
    </MembersSection>
  );
}

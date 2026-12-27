import { useQuery } from '@tanstack/react-query';
import { graphql } from '../../../graphql/index.ts';
import { useApi } from '../../../utils/api.ts';
import { ROLE_NAMES } from '../../../utils/role-names.ts';
import { ACCOUNTS_KEY, type Account } from '../../../utils/session.ts';
import { Avatar } from '../../Avatar/Avatar.tsx';
import { LoadStatus } from '../../LoadStatus/LoadStatus.tsx';
import { PageSection } from '../../PageSection/PageSection.tsx';

const Accounts = graphql(`
  query Accounts {
    accounts {
      name
      email
      role
    }
  }
`);

/** Everyone with an account. `you` is whoever is signed in. */
export function PeopleList({ you }: { you: Account }) {
  const api = useApi();
  const people = useQuery({
    queryKey: ACCOUNTS_KEY,
    queryFn: ({ signal }) => api.query(Accounts, {}, signal),
  });
  return (
    <PageSection title="People" description="Everyone here can see every project.">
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
    </PageSection>
  );
}

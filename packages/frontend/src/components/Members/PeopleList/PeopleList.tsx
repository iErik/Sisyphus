import { useQuery } from '@tanstack/react-query';
import { graphql } from '../../../graphql/index.ts';
import { useApi } from '../../../utils/api.ts';
import { formatHoursLeft } from '../../../utils/dates.ts';
import { findResetLink, resetLinksQuery } from '../../../utils/reset-links.ts';
import { ROLE_NAMES } from '../../../utils/role-names.ts';
import { ACCOUNTS_KEY, type Account } from '../../../utils/session.ts';
import { useEveryMinute } from '../../../utils/use-every-minute.ts';
import { Avatar } from '../../Avatar/Avatar.tsx';
import { LoadStatus } from '../../LoadStatus/LoadStatus.tsx';
import { PageSection } from '../../PageSection/PageSection.tsx';
import { PersonMenu } from '../PersonMenu/PersonMenu.tsx';

const Accounts = graphql(`
  query Accounts {
    accounts {
      name
      email
      role
    }
  }
`);

/** Everyone with an account. Admins also manage reset links here. `you` is whoever is signed in. */
export function PeopleList({ you }: { you: Account }) {
  const api = useApi();
  const people = useQuery({
    queryKey: ACCOUNTS_KEY,
    queryFn: ({ signal }) => api.query(Accounts, {}, signal),
  });
  const isAdmin = you.role === 'admin';
  const resetLinks = useQuery({ ...resetLinksQuery(api), enabled: isAdmin });
  // Keeps the hours right, and hides a link once it has expired.
  useEveryMinute();
  return (
    <PageSection title="People" description="Everyone here can see every project.">
      <LoadStatus query={people} loading="Loading people…" />
      {people.data && resetLinks.isLoadingError && (
        <div className="mb-5.5">
          <LoadStatus query={resetLinks} loading="Loading reset links…" />
        </div>
      )}
      {people.data && (
        <ul className="grid grid-cols-1 gap-5.5">
          {people.data.accounts.map((account) => {
            const isYou = account.email === you.email;
            const resetLink = findResetLink(resetLinks.data, account.email);
            return (
              <li key={account.email} className="flex min-h-10 flex-wrap items-center gap-x-3 sm:flex-nowrap">
                <Avatar account={account} size={30} />
                <div className="min-w-0 flex-1">
                  <p className="flex">
                    <span className="truncate">{account.name}</span>
                    {/* Never cut off, however long the name is. */}
                    {isYou && <span className="whitespace-pre"> (you)</span>}
                  </p>
                  <p className="truncate text-xs text-muted">{account.email}</p>
                </div>
                {resetLink && (
                  // On a phone, this gets a line of its own below the rest.
                  <p className="text-xs text-muted max-sm:order-last max-sm:mt-1 max-sm:w-full">
                    Reset link expires {formatHoursLeft(new Date(resetLink.expiresAt))}
                  </p>
                )}
                <span className="text-right text-xs text-muted sm:w-16">{ROLE_NAMES[account.role]}</span>
                {isAdmin && (
                  <div className="-mr-1.5 -ml-2 size-8">
                    {/* Only once it's known who has a link, so that nobody replaces one by accident. */}
                    {resetLinks.data && <PersonMenu person={account} isYou={isYou} resetLink={resetLink} />}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </PageSection>
  );
}

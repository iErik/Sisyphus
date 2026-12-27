import { useRouteContext } from '@tanstack/react-router';
import { PeopleList } from '../../components/Members/PeopleList/PeopleList.tsx';

/** Who has an account. */
export function MembersPage() {
  const { account } = useRouteContext({ from: '/app' });
  return (
    <div className="mx-auto max-w-180 pt-9 pb-16">
      <h1 className="text-[28px]/[34px] font-medium tracking-[-0.02em]">Members</h1>
      <PeopleList you={account} />
    </div>
  );
}

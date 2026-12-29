import { Avatar } from '../../Avatar/Avatar.tsx';

interface AssigneeProps {
  account: { name: string; email: string };
  size: 20 | 22;
}

/** Whoever an issue is assigned to, as initials. Their name shows on hover, and screen readers say it. */
export function Assignee({ account, size }: AssigneeProps) {
  return (
    <span title={account.name}>
      <Avatar account={account} size={size} />
      <span className="sr-only">Assigned to {account.name}</span>
    </span>
  );
}

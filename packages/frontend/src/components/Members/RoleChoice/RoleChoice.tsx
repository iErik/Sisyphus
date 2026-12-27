import { useId } from 'react';
import type { Role } from '../../../graphql/graphql.ts';
import { ROLE_NAMES } from '../../../utils/role-names.ts';

const ROLES: Role[] = ['MEMBER', 'ADMIN'];
const HELP: Record<Role, string> = {
  MEMBER: 'Can work on issues in every project.',
  ADMIN: 'Can also create projects, change their settings and invite people.',
};

interface RoleChoiceProps {
  role: Role;
  onChange: (role: Role) => void;
}

/** Chooses the role of a new account. */
export function RoleChoice({ role, onChange }: RoleChoiceProps) {
  const id = useId();
  return (
    <fieldset aria-describedby={`${id}-help`}>
      <legend className="text-xs font-semibold">Role</legend>
      <div className="mt-2 flex h-11 rounded-full border border-line bg-field p-1">
        {ROLES.map((option) => (
          <label
            key={option}
            className="relative grid flex-1 cursor-pointer place-items-center rounded-full text-muted outline-offset-2 outline-primary has-checked:bg-action has-checked:font-semibold has-checked:text-on-action has-focus-visible:outline-2"
          >
            <input
              type="radio"
              name={`${id}-role`}
              className="sr-only"
              checked={option === role}
              onChange={() => {
                onChange(option);
              }}
            />
            {ROLE_NAMES[option]}
          </label>
        ))}
      </div>
      <p id={`${id}-help`} aria-live="polite" className="mt-2 text-xs text-muted">
        {HELP[role]}
      </p>
    </fieldset>
  );
}

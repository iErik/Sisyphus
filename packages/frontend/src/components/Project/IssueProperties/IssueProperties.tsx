import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { Priority } from '../../../graphql/graphql.ts';
import { accountsQuery } from '../../../utils/accounts.ts';
import { useApi } from '../../../utils/api.ts';
import { changeIssue } from '../../../utils/issue-changes.ts';
import type { KnownIssue } from '../../../utils/issue.ts';
import type { StatusWithIssues } from '../../../utils/issues.ts';
import { useAccount } from '../../../utils/session.ts';
import { Avatar } from '../../Avatar/Avatar.tsx';
import { Icon } from '../../Icon/Icon.tsx';
import { Picker, type PickerOption } from '../../Picker/Picker.tsx';
import { PriorityIcon, PRIORITY_NAMES } from '../PriorityIcon/PriorityIcon.tsx';
import { StatusDot } from '../StatusDot/StatusDot.tsx';

const PRIORITY_ORDER = ['URGENT', 'HIGH', 'MEDIUM', 'LOW', 'NONE'] as const satisfies readonly Priority[];
const PRIORITY_LABELS: Record<Priority, string> = {
  URGENT: 'Urgent',
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
  NONE: 'No priority',
};
const BUTTON = 'flex h-8 min-w-0 max-w-full items-center gap-2 rounded-full px-3 text-left text-xs outline-offset-2 outline-primary focus-visible:outline-2 disabled:text-disabled';
const BUSY = 'glass hover:bg-glass-hovered';
const IDLE = 'glass text-disabled';

interface IssuePropertiesProps {
  issue: KnownIssue;
  prefix: string;
  statuses: StatusWithIssues[];
  /** The panel shows them as a row, and the large window as a sidebar with labels. */
  layout?: 'panel' | 'window';
  /** Undefined until the project is known. */
  isArchived: boolean | undefined;
  isLost: boolean;
}

/** The status, priority and assignee of an issue, which can be changed unless the project is archived. */
export function IssueProperties({ issue, prefix, statuses, layout = 'panel', isArchived, isLost }: IssuePropertiesProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const you = useAccount();
  const accounts = useQuery({ ...accountsQuery(api), enabled: isArchived === false });
  const { status, priority, assignee } = issue;
  const isWindow = layout === 'window';

  if (isArchived === undefined) return null;
  if (isArchived) {
    const statusValue = (
      <>
        <StatusDot color={status.color} />
        <span className="truncate">{status.name}</span>
      </>
    );
    const priorityValue = <PriorityIcon priority={priority} isNamed />;
    const assigneeValue = (
      <>
        {assignee && <Avatar account={assignee} size={22} />}
        <span className={assignee ? 'truncate' : 'text-muted'}>{assignee?.name ?? 'No assignee'}</span>
      </>
    );
    if (isWindow) {
      return (
        <dl aria-label="Properties" className="grid gap-5 text-xs">
          <div>
            <dt className="mb-2 text-muted">Status</dt>
            <dd className="flex min-w-0 items-center gap-2.25">{statusValue}</dd>
          </div>
          <div>
            <dt className="mb-2 text-muted">Priority</dt>
            <dd className="flex min-w-0 items-center gap-2.25">{priorityValue}</dd>
          </div>
          <div>
            <dt className="mb-2 text-muted">Assignee</dt>
            <dd className="flex min-w-0 items-center gap-2.25">{assigneeValue}</dd>
          </div>
        </dl>
      );
    }
    return (
      <ul aria-label="Properties" className="mb-5 grid grid-cols-2 gap-x-2 gap-y-3 text-xs *:flex *:min-w-0 *:items-center *:gap-2.25">
        <li>{statusValue}</li>
        <li>{priorityValue}</li>
        <li>{assigneeValue}</li>
      </ul>
    );
  }

  const statusOptions: PickerOption[] = statuses.map((one) => ({
    value: one.id,
    label: one.name,
    icon: <StatusDot color={one.color} />,
  }));
  const priorityOptions: PickerOption<Priority>[] = PRIORITY_ORDER.map((one) => ({
    value: one,
    label: PRIORITY_LABELS[one],
    accessibleName: PRIORITY_NAMES[one],
    icon: (
      <span aria-hidden="true">
        <PriorityIcon priority={one} />
      </span>
    ),
  }));
  const everyone = accounts.data?.accounts ?? [];
  const nameCounts = new Map<string, number>();
  for (const account of everyone) nameCounts.set(account.name, (nameCounts.get(account.name) ?? 0) + 1);
  const sorted = [...everyone].sort((one, other) => one.name.localeCompare(other.name) || one.email.localeCompare(other.email));
  const assigneeOptions: PickerOption<string | null>[] = [
    ...sorted.filter((account) => account.email === you.email),
    ...sorted.filter((account) => account.email !== you.email),
  ].map((account) => ({
    value: account.email,
    label: account.name,
    detail: (nameCounts.get(account.name) ?? 0) > 1 ? account.email : undefined,
    note: account.email === you.email ? 'You' : undefined,
    keywords: [account.email],
    icon: <Avatar account={account} size={20} />,
  }));
  assigneeOptions.push({
    value: null,
    label: 'No assignee',
    icon: <Icon name="person" />,
  });

  const disabled = isLost;
  const statusDisabled = disabled || statuses.length === 0;
  const assigneeDetail = assignee && (nameCounts.get(assignee.name) ?? 0) > 1 ? assignee.email : undefined;
  const assigneeLabel = assignee ? `${assignee.name}${assigneeDetail ? ` (${assigneeDetail})` : ''}` : 'No assignee';
  const statusTrigger = (
    <button
      type="button"
      aria-label={`Change status: ${status.name}`}
      disabled={statusDisabled}
      className={`${BUTTON} ${statusDisabled ? IDLE : BUSY}`}
    >
      <StatusDot color={status.color} />
      <span className="truncate">{status.name}</span>
    </button>
  );
  const priorityTrigger = (
    <button
      type="button"
      aria-label={`Change priority: ${PRIORITY_NAMES[priority]}`}
      disabled={disabled}
      className={`${BUTTON} ${disabled ? IDLE : BUSY}`}
    >
      <span aria-hidden="true">
        <PriorityIcon priority={priority} />
      </span>
      <span className="truncate">{PRIORITY_LABELS[priority]}</span>
    </button>
  );
  const assigneeTrigger = (
    <button
      type="button"
      aria-label={`Change assignee: ${assigneeLabel}`}
      disabled={disabled || accounts.data === undefined}
      className={`${BUTTON} ${disabled || accounts.data === undefined ? IDLE : BUSY}`}
    >
      {assignee ? <Avatar account={assignee} size={20} /> : <Icon name="person" />}
      <span className={assignee ? 'truncate' : 'truncate text-muted'}>{assignee?.name ?? 'No assignee'}</span>
      {assigneeDetail && <span className="truncate text-muted">({assigneeDetail})</span>}
    </button>
  );

  const statusControl = (
    <Picker
      label="Change status"
      subject="status"
      options={statusOptions}
      value={status.id}
      onChoose={(value) => { void changeIssue(queryClient, api, prefix, issue.id, { status: value }, { statuses, accounts: everyone }); }}
      shortcut="S"
      trigger={statusTrigger}
    />
  );
  const priorityControl = (
    <Picker
      label="Change priority"
      subject="priority"
      options={priorityOptions}
      value={priority}
      onChoose={(value) => { void changeIssue(queryClient, api, prefix, issue.id, { priority: value }, { statuses, accounts: everyone }); }}
      shortcut="P"
      trigger={priorityTrigger}
    />
  );
  const assigneeControl = (
    <Picker
      label="Assign to"
      subject="person"
      options={assigneeOptions}
      value={assignee?.email ?? null}
      onChoose={(value) => { void changeIssue(queryClient, api, prefix, issue.id, { assignee: value }, { statuses, accounts: everyone }); }}
      shortcut="A"
      trigger={assigneeTrigger}
    />
  );

  if (isWindow) {
    return (
      <dl aria-label="Properties" className="grid gap-5 text-xs">
        <Property label="Status" control={statusControl} />
        <Property label="Priority" control={priorityControl} />
        <Property label="Assignee" control={assigneeControl} />
      </dl>
    );
  }
  return (
    <ul aria-label="Properties" className="mb-5 grid grid-cols-2 gap-2 text-xs *:flex *:min-w-0">
      <li>{statusControl}</li>
      <li>{priorityControl}</li>
      <li>{assigneeControl}</li>
    </ul>
  );
}

function Property({ label, control }: { label: string; control: ReactNode }) {
  return (
    <div>
      <dt className="mb-2 text-muted">{label}</dt>
      <dd className="flex min-w-0">{control}</dd>
    </div>
  );
}

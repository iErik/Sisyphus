import { INVITE_LIMITS } from '@sisyphus/shared';
import { DropdownMenu } from 'radix-ui';
import { useId } from 'react';
import { addDays, formatDay } from '../../../utils/dates.ts';
import { Icon } from '../../Icon/Icon.tsx';

const { days: limits } = INVITE_LIMITS;
const CHOICES = [1, limits.default, 14, limits.max];

interface ExpiryFieldProps {
  days: number;
  onChange: (days: number) => void;
}

/** Chooses for how many days a link works. */
export function ExpiryField({ days, onChange }: ExpiryFieldProps) {
  const id = useId();
  return (
    <div>
      <span id={`${id}-label`} className="text-xs font-semibold">
        Expires
      </span>
      {/* Radix's own select, and its modal menus, add a style that the server's security policy blocks. */}
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger
          id={`${id}-value`}
          aria-labelledby={`${id}-label ${id}-value`}
          className="mt-2 flex h-11 w-full items-center justify-between rounded-2xl border border-line bg-field px-3.75 outline-primary focus-visible:outline-2"
        >
          {describe(days)}
          <Icon name="chevron" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content
          sideOffset={6}
          className="z-10 w-(--radix-dropdown-menu-trigger-width) rounded-3xl border border-menu-line bg-menu p-2 shadow-menu outline-none"
        >
          <DropdownMenu.RadioGroup
            value={days.toString()}
            onValueChange={(value) => {
              onChange(Number(value));
            }}
          >
            {CHOICES.map((choice) => (
              <DropdownMenu.RadioItem
                key={choice}
                value={choice.toString()}
                className="flex h-11 cursor-pointer items-center justify-between rounded-2xl px-3.5 outline-none data-highlighted:bg-menu-highlight"
              >
                {describe(choice)}
                <DropdownMenu.ItemIndicator>
                  <Icon name="check" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    </div>
  );
}

function describe(days: number): string {
  return `${days.toString()} ${days === 1 ? 'day' : 'days'}, until ${formatDay(addDays(days))}`;
}

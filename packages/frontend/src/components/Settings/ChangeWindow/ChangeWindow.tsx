import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { FieldErrors } from '../../../utils/field-errors.ts';
import type { Account } from '../../../utils/session.ts';
import { AccountForm } from '../../AccountForm/AccountForm.tsx';
import { SmallWindow } from '../../SmallWindow/SmallWindow.tsx';

/** What each of these windows gets from the page. */
export interface ChangeWindowProps {
  account: Account;
  /** Runs when someone cancels. */
  onClose: () => void;
  onChanged: () => void;
}

interface Props<Details, Answer> extends Omit<ChangeWindowProps, 'account' | 'onChanged'> {
  title: string;
  description: string;
  submitLabel: string;
  busyLabel: string;
  /** Checks everything but the current password. */
  findErrors: (typed: Details) => FieldErrors<Details>;
  /** What to show next to the fields for errors other than a wrong password, by their code. */
  fieldAnswers?: Partial<Record<string, FieldErrors<Details>>>;
  send: (details: Details) => Promise<Answer>;
  onSent: (answer: Answer) => void;
  /** The fields, one of them a `CurrentPasswordField`. */
  children: (errors: FieldErrors<Details>) => ReactNode;
}

/** A window for changing how someone signs in, which asks for their current password. */
export function ChangeWindow<Details extends { currentPassword: string }, Answer>({
  title,
  description,
  findErrors,
  fieldAnswers,
  send,
  onSent,
  onClose,
  ...form
}: Props<Details, Answer>) {
  // Without `gcTime`, the cache would keep the passwords after the window closes.
  const change = useMutation({ mutationFn: send, onSuccess: onSent, gcTime: 0 });
  return (
    <SmallWindow title={title} description={description} staysOpen={change.isPending} onClose={onClose}>
      <div className="mt-5">
        <AccountForm
          {...form}
          findErrors={(typed) => ({
            ...findErrors(typed),
            currentPassword: typed.currentPassword === '' ? 'Enter your current password' : undefined,
          })}
          mutation={change}
          completeAnswers={['TOO_MANY_ATTEMPTS']}
          fieldAnswers={{
            ...fieldAnswers,
            WRONG_PASSWORD: { currentPassword: 'This isn’t your current password.' } as FieldErrors<Details>,
          }}
          onCancel={onClose}
        />
      </div>
    </SmallWindow>
  );
}

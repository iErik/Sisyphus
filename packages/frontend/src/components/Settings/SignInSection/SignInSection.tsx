import { useState } from 'react';
import type { Account } from '../../../utils/session.ts';
import { Button } from '../../Button/Button.tsx';
import { PageSection } from '../../PageSection/PageSection.tsx';
import { EmailWindow } from '../EmailWindow/EmailWindow.tsx';
import { PasswordWindow } from '../PasswordWindow/PasswordWindow.tsx';

/** What changes in a window of its own, and what to say afterwards. */
const DETAILS = [
  {
    title: 'Email',
    action: 'Change email',
    Window: EmailWindow,
    changed: 'Your email was changed. Use the new one the next time you sign in.',
  },
  {
    title: 'Password',
    help: 'Changing it signs out your other devices.',
    action: 'Change password',
    Window: PasswordWindow,
    changed: 'Your password was changed, and your other devices were signed out.',
  },
];

interface SignInSectionProps {
  account: Account;
  /** Gets what to tell someone after a change, and nothing once they start another. */
  onMessage: (message: string | undefined) => void;
}

/** What someone signs in with. */
export function SignInSection({ account, onMessage }: SignInSectionProps) {
  const [changing, setChanging] = useState<(typeof DETAILS)[number]>();
  const open = (detail: typeof changing) => {
    setChanging(detail);
    onMessage(undefined);
  };
  const close = (message?: string) => {
    setChanging(undefined);
    onMessage(message);
  };
  return (
    <PageSection title="Sign-in" description="What you use to sign in to Sisyphus." contents="rows">
      <div className="grid grid-cols-1 gap-0.5">
        {DETAILS.map((detail) => (
          // On a phone, the button goes below the rest.
          <div key={detail.title} className="flex min-h-15 flex-wrap items-center gap-x-4 gap-y-2 max-sm:py-2">
            <div className="min-w-0 flex-1 text-xs max-sm:basis-full">
              <h3 className="font-semibold">{detail.title}</h3>
              <p className="mt-0.75 wrap-anywhere text-muted">{detail.help ?? account.email}</p>
            </div>
            <Button look="secondary" onClick={() => { open(detail); }}>
              {detail.action}
            </Button>
          </div>
        ))}
      </div>
      {changing && (
        <changing.Window
          account={account}
          onClose={() => { close(); }}
          onChanged={() => { close(changing.changed); }}
        />
      )}
    </PageSection>
  );
}

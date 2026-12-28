import { useState } from 'react';
import { Notice } from '../../components/Notice/Notice.tsx';
import { ProfileSection } from '../../components/Settings/ProfileSection/ProfileSection.tsx';
import { SignInSection } from '../../components/Settings/SignInSection/SignInSection.tsx';
import { useAccount } from '../../utils/session.ts';

/** Where people change their own details. */
export function SettingsPage() {
  const account = useAccount();
  const [message, setMessage] = useState<string>();
  return (
    <div className="mx-auto max-w-180 pt-9 pb-16">
      <h1 className="text-[28px]/[34px] font-medium tracking-[-0.02em]">Settings</h1>
      {message && (
        <div ref={scrollIntoView} className="mt-8 scroll-mt-4">
          <Notice kind="info" message={message} />
        </div>
      )}
      <ProfileSection account={account} />
      <SignInSection account={account} onMessage={setMessage} />
    </div>
  );
}

/** On a phone, what someone just changed is so far down that they wouldn't see the message above it. */
function scrollIntoView(element: HTMLElement | null): void {
  element?.scrollIntoView({ block: 'nearest' });
}

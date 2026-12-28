import { ProfileSection } from '../../components/Settings/ProfileSection/ProfileSection.tsx';
import { useAccount } from '../../utils/session.ts';

/** Where people change their own details. */
export function SettingsPage() {
  const account = useAccount();
  return (
    <div className="mx-auto max-w-180 pt-9 pb-16">
      <h1 className="text-[28px]/[34px] font-medium tracking-[-0.02em]">Settings</h1>
      <ProfileSection account={account} />
    </div>
  );
}

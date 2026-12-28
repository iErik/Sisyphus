import { useNavigate } from '@tanstack/react-router';
import type { Account } from '../../../utils/session.ts';
import { useSignOut } from '../../../utils/use-sign-out.ts';
import { Button } from '../../Button/Button.tsx';
import { CardLayout } from '../../CardLayout/CardLayout.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { PrimaryButton } from '../../PrimaryButton/PrimaryButton.tsx';

interface AlreadySignedInProps {
  /** Whoever is signed in. */
  account: Account;
  /** Runs once the server has signed them out. */
  onSignOut: () => void;
}

/** What someone with an account sees at an invite link that works. */
export function AlreadySignedIn({ account, onSignOut }: AlreadySignedInProps) {
  const navigate = useNavigate();
  const signOut = useSignOut(onSignOut);
  return (
    <CardLayout
      title="You’re already signed in"
      description="This invite creates a new account. To use it, sign out first. The link will still work."
    >
      <p className="text-xs wrap-anywhere text-muted">Signed in as {account.email}</p>
      <div className="mt-3 grid gap-3">
        {signOut.error && <Notice kind="error" message={signOut.error.message} />}
        <PrimaryButton autoFocus onClick={() => void navigate({ to: '/', replace: true })}>
          Go to Sisyphus
        </PrimaryButton>
        <Button look="secondary" isLarge isBusy={signOut.isPending} onClick={signOut.start}>
          {signOut.isPending ? 'Signing out…' : 'Sign out and use the invite'}
        </Button>
      </div>
    </CardLayout>
  );
}

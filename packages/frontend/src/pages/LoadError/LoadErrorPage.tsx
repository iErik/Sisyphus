import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { useState } from 'react';
import { AccountPage } from '../../components/AccountPage/AccountPage.tsx';
import { Button } from '../../components/Button/Button.tsx';
import { ErrorNotice } from '../../components/ErrorNotice/ErrorNotice.tsx';

/** Takes the place of a page that can't open, such as when the server is unreachable. */
export function LoadErrorPage({ error }: ErrorComponentProps) {
  const router = useRouter();
  const [isBusy, setIsBusy] = useState(false);
  const tryAgain = async () => {
    if (isBusy) return;
    setIsBusy(true);
    await router.invalidate();
    setIsBusy(false);
  };
  return (
    <AccountPage title="Sisyphus can’t open">
      <div className="grid gap-5">
        {!isBusy && (
          <ErrorNotice message={error instanceof Error ? error.message : 'Something went wrong.'} />
        )}
        <Button type="button" isBusy={isBusy} busyLabel="Trying again…" onClick={() => void tryAgain()}>
          Try again
        </Button>
      </div>
    </AccountPage>
  );
}

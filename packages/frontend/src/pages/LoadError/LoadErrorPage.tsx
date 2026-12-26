import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { useState } from 'react';
import { CardLayout } from '../../components/CardLayout/CardLayout.tsx';
import { Notice } from '../../components/Notice/Notice.tsx';
import { PrimaryButton } from '../../components/PrimaryButton/PrimaryButton.tsx';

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
    <CardLayout title="Sisyphus can’t open">
      <div className="grid gap-5">
        {!isBusy && (
          <Notice
            kind="error"
            message={error instanceof Error ? error.message : 'Something went wrong.'}
          />
        )}
        <PrimaryButton type="button" isBusy={isBusy} busyLabel="Trying again…" onClick={() => void tryAgain()}>
          Try again
        </PrimaryButton>
      </div>
    </CardLayout>
  );
}

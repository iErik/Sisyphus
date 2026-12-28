import { useNavigate } from '@tanstack/react-router';
import type { DeadLinkReason } from '../../utils/links.ts';
import { CardLayout } from '../CardLayout/CardLayout.tsx';
import { PrimaryButton } from '../PrimaryButton/PrimaryButton.tsx';

/** What to say for each reason. */
export type DeadLinkTexts = Record<DeadLinkReason, { title: string; description: string }>;

interface DeadLinkProps {
  reason: DeadLinkReason;
  texts: DeadLinkTexts;
  isSignedIn: boolean;
}

/** Says why an invite or reset link doesn't work, and what to do about it. */
export function DeadLink({ reason, texts, isSignedIn }: DeadLinkProps) {
  const navigate = useNavigate();
  const leadTo = (to: '/' | '/sign-in', label: string) => (
    <PrimaryButton onClick={() => void navigate({ to, replace: true })}>{label}</PrimaryButton>
  );
  return (
    // With a new key, the title gets the focus again when another link doesn't work either.
    <CardLayout key={reason} {...texts[reason]} isTitleFocused>
      {isSignedIn && leadTo('/', 'Go to Sisyphus')}
      {!isSignedIn && reason === 'USED' && leadTo('/sign-in', 'Sign in')}
    </CardLayout>
  );
}

import { useNavigate } from '@tanstack/react-router';
import type { DeadInviteCode } from '../../../utils/invite-links.ts';
import { CardLayout } from '../../CardLayout/CardLayout.tsx';
import { PrimaryButton } from '../../PrimaryButton/PrimaryButton.tsx';

const EXPLANATIONS: Record<DeadInviteCode, { title: string; description: string }> = {
  INVITE_EXPIRED: {
    title: 'This invite has expired',
    description: 'Invites only work for a limited time. Ask an admin for a new link.',
  },
  INVITE_REVOKED: {
    title: 'This invite was revoked',
    description:
      'An admin turned this link off. If you still need an account, ask an admin for a new link.',
  },
  INVITE_USED: {
    title: 'This invite was already used',
    description:
      'Each link creates one account. If you used it, sign in. If you didn’t, ask an admin for a new link.',
  },
  INVITE_UNKNOWN: {
    title: 'This link doesn’t work',
    description:
      'Part of it may be missing. Check that you copied the whole link, or ask an admin for a new one.',
  },
};

interface DeadInviteProps {
  code: DeadInviteCode;
  isSignedIn: boolean;
}

/** Says why an invite link doesn't work, and what to do about it. */
export function DeadInvite({ code, isSignedIn }: DeadInviteProps) {
  const navigate = useNavigate();
  const leadTo = (to: '/' | '/sign-in', label: string) => (
    <PrimaryButton onClick={() => void navigate({ to, replace: true })}>{label}</PrimaryButton>
  );
  return (
    <CardLayout {...EXPLANATIONS[code]} isTitleFocused>
      {isSignedIn && leadTo('/', 'Go to Sisyphus')}
      {!isSignedIn && code === 'INVITE_USED' && leadTo('/sign-in', 'Sign in')}
    </CardLayout>
  );
}

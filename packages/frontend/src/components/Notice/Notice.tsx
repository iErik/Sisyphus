import { Icon } from '../Icon/Icon.tsx';

const LOOKS = {
  error: { icon: 'warning', box: 'border border-danger-line bg-input-error text-danger', text: '' },
  info: { icon: 'info', box: 'glass text-muted', text: 'text-notice' },
  locked: { icon: 'lock', box: 'glass text-muted', text: 'text-notice' },
} as const;

interface NoticeProps {
  kind: keyof typeof LOOKS;
  message: string;
}

/** A message that isn't about one field. Screen readers announce it when it appears, unless it's always there. */
export function Notice({ kind, message }: NoticeProps) {
  const { icon, box, text } = LOOKS[kind];
  return (
    <p role={kind === 'locked' ? undefined : 'alert'} className={`flex gap-2.5 rounded-2xl px-4 py-3 text-xs ${box}`}>
      <Icon name={icon} />
      <span className={text}>{message}</span>
    </p>
  );
}

import { Icon } from '../Icon/Icon.tsx';

/** A failure that isn't about one field. Screen readers announce it when it appears. */
export function ErrorNotice({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="flex gap-2.5 rounded-2xl border border-danger-line bg-field px-4 py-3 text-xs text-danger"
    >
      <Icon name="warning" />
      {message}
    </p>
  );
}

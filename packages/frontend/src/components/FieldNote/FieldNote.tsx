import { Icon } from '../Icon/Icon.tsx';

interface FieldNoteProps {
  /** For the field's `aria-describedby`. */
  id: string;
  help: string | undefined;
  /** Takes the place of the help. */
  error: string | undefined;
}

/** The help or error below a field. */
export function FieldNote({ id, help, error }: FieldNoteProps) {
  const note = error ?? help;
  return (
    // Always on the page, because screen readers only announce changes inside it.
    <div aria-live="polite">
      {note && (
        <p id={id} className={`mt-2 flex gap-1.5 text-xs ${error ? 'text-danger' : 'text-muted'}`}>
          {error && <Icon name="warning" />}
          {note}
        </p>
      )}
    </div>
  );
}

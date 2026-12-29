import { useId, type ComponentProps } from 'react';
import { FieldNote } from '../FieldNote/FieldNote.tsx';

interface TextAreaProps extends Omit<ComponentProps<'textarea'>, 'id' | 'className'> {
  label: string;
  error?: string | undefined;
}

/** A field for a text of several lines, with its label. Looks like a `TextField`. */
export function TextArea({ label, error, ...textarea }: TextAreaProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const line = error
    ? 'border-danger-line inset-ring-danger-line focus:inset-ring-1'
    : 'border-line inset-ring-primary focus:border-primary focus:inset-ring-[0.5px]';
  return (
    <div>
      <label htmlFor={id} className="text-xs font-semibold">
        {label}
      </label>
      <textarea
        {...textarea}
        id={id}
        aria-invalid={error !== undefined}
        aria-describedby={error && noteId}
        className={`mt-2 block h-21 w-full resize-none rounded-2xl border bg-field px-3.75 py-2.75 outline-none ${line}`}
      />
      <FieldNote id={noteId} help={undefined} error={error} />
    </div>
  );
}

import { useId, type ComponentProps } from 'react';
import { FieldNote } from '../FieldNote/FieldNote.tsx';
import { Icon } from '../Icon/Icon.tsx';

interface TextAreaProps extends Omit<ComponentProps<'textarea'>, 'id' | 'className'> {
  label: string;
  error?: string | undefined;
  /** Shows a lock, because someone may only read it. */
  isLocked?: boolean;
}

/**
 * A field for a text of several lines, with its label. Looks like a `TextField`. It grows with its text from
 * three lines to ten, and then scrolls. Browsers that can't do that keep it at three.
 */
export function TextArea({ label, error, isLocked = false, ...textarea }: TextAreaProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const box = error ? 'field-box-error' : isLocked ? 'field-box-locked' : 'field-box';
  return (
    <div>
      <label htmlFor={id} className="text-xs font-semibold">
        {label}
      </label>
      <div className="relative mt-2">
        <textarea
          readOnly={isLocked}
          {...textarea}
          id={id}
          aria-invalid={error !== undefined}
          aria-describedby={error && noteId}
          className={`block field-sizing-content max-h-55 min-h-21 w-full resize-none rounded-2xl py-2.75 pl-3.75 wrap-anywhere outline-none scrollbar-quiet ${box} ${isLocked ? 'pr-10' : 'pr-3.75'}`}
        />
        {isLocked && (
          <span className="absolute top-3 right-3.75 text-muted">
            <Icon name="lock" />
          </span>
        )}
      </div>
      <FieldNote id={noteId} help={undefined} error={error} />
    </div>
  );
}

import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { Icon } from '../Icon/Icon.tsx';

interface TextFieldProps extends Omit<ComponentProps<'input'>, 'id' | 'className' | 'type'> {
  label: string;
  type?: 'text' | 'email' | 'password';
  /** What to know before filling it in. */
  help?: string;
  /** Takes the place of the help. */
  error?: string | undefined;
  /** A button at the end of the field. It takes the place of the lock. */
  button?: ReactNode;
}

/** A field with its label. A password has a button to show it, and a read-only field has a lock. */
export function TextField({ label, type = 'text', help, error, button, ...input }: TextFieldProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const [isShown, setIsShown] = useState(false);
  const isPassword = type === 'password';
  const note = error ?? help;
  const line = error
    ? 'border-danger-line inset-ring-danger-line has-[input:focus]:inset-ring-1'
    : 'border-line inset-ring-primary has-[input:focus]:border-primary has-[input:focus]:inset-ring-[0.5px]';
  const fill = input.readOnly ? 'bg-card text-muted' : 'bg-field';
  const end = button ? 'pr-1.5' : isPassword ? 'pr-2' : 'pr-3.75';
  return (
    <div>
      <label htmlFor={id} className="text-xs font-semibold">
        {label}
      </label>
      <div
        className={`mt-2 flex h-11 items-center gap-2 rounded-2xl border pl-3.75 ${end} ${line} ${fill}`}
      >
        <input
          {...input}
          id={id}
          type={isShown ? 'text' : type}
          aria-invalid={error !== undefined}
          aria-describedby={note && noteId}
          className="h-full min-w-0 flex-1 outline-none"
        />
        {button}
        {input.readOnly && !button && <Icon name="lock" />}
        {isPassword && (
          <button
            type="button"
            aria-label={isShown ? 'Hide password' : 'Show password'}
            className="h-7 rounded-full px-2.5 text-xs font-semibold outline-primary focus-visible:outline-2"
            onClick={() => {
              setIsShown(!isShown);
            }}
          >
            {isShown ? 'Hide' : 'Show'}
          </button>
        )}
      </div>
      {/* Always on the page, because screen readers only announce changes inside it. */}
      <div aria-live="polite">
        {note && (
          <p id={noteId} className={`mt-2 flex gap-1.5 text-xs ${error ? 'text-danger' : 'text-muted'}`}>
            {error && <Icon name="warning" />}
            {note}
          </p>
        )}
      </div>
    </div>
  );
}

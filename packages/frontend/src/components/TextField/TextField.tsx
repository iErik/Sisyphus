import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { FieldNote } from '../FieldNote/FieldNote.tsx';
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
  const box = error
    ? 'border border-danger-line bg-input-error inset-ring-danger-line has-[input:focus]:inset-ring-1'
    : `inset-ring-primary has-[input:focus]:border-primary has-[input:focus]:inset-ring-[0.5px] ${input.readOnly ? 'border border-input-line-locked bg-input-locked' : 'field-box has-[input:focus]:bg-input-focused'}`;
  const end = button ? 'pr-1.5' : isPassword ? 'pr-2' : 'pr-3.75';
  return (
    <div>
      <label htmlFor={id} className="text-xs font-semibold">
        {label}
      </label>
      <div
        className={`mt-2 flex h-11 items-center gap-2 rounded-2xl pl-3.75 ${end} ${box} ${input.readOnly ? 'text-muted' : ''}`}
      >
        <input
          {...input}
          id={id}
          type={isShown ? 'text' : type}
          aria-invalid={error !== undefined}
          aria-describedby={(error ?? help) && noteId}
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
      <FieldNote id={noteId} help={help} error={error} />
    </div>
  );
}

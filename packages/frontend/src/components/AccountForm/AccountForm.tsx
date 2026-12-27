import { useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import { flushSync } from 'react-dom';
import { RequestError } from '../../utils/api.ts';
import { Notice } from '../Notice/Notice.tsx';
import { PrimaryButton } from '../PrimaryButton/PrimaryButton.tsx';

/** What is wrong with each field, if anything. */
export type FieldErrors<Details> = Partial<Record<keyof Details, string | undefined>>;

interface AccountFormProps<Details, Answer> {
  /** Checks what someone typed, before it's sent. */
  findErrors: (typed: Details) => FieldErrors<Details>;
  /** Sends it to the server. */
  mutation: UseMutationResult<Answer, Error, Details>;
  /** Codes of errors that already say what to do. Others add that the form is still filled in. */
  completeAnswers: string[];
  /** What to show next to the fields for errors that are about one, by their code. */
  fieldAnswers?: Partial<Record<string, FieldErrors<Details>>>;
  submitLabel: string;
  /** Takes the place of the submit label while sending. */
  busyLabel: string;
  /** The fields, each with the name of one of the details. */
  children: (errors: FieldErrors<Details>) => ReactNode;
}

/** A form that shows what is wrong next to each field, and failures of the server above its button. */
export function AccountForm<Details, Answer>({
  findErrors,
  mutation,
  completeAnswers,
  fieldAnswers = {},
  submitLabel,
  busyLabel,
  children,
}: AccountFormProps<Details, Answer>) {
  const queryClient = useQueryClient();
  const [errors, setErrors] = useState<FieldErrors<Details>>({});

  const findAnswer = ({ code }: Partial<RequestError>) =>
    code === undefined ? undefined : fieldAnswers[code];
  const showErrors = (form: HTMLFormElement, found: FieldErrors<Details>) => {
    // Shows the errors first, so that a screen reader finds them when it gets to the field.
    flushSync(() => {
      setErrors(found);
    });
    form.querySelector<HTMLInputElement>('[aria-invalid=true]')?.focus();
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Asks the client, because `mutation` only knows about a first click after the next render.
    if (queryClient.isMutating() > 0) return;
    const form = event.currentTarget;
    const typed = Object.fromEntries(new FormData(form)) as Details;
    const found = findErrors(typed);
    mutation.reset();
    showErrors(form, found);
    if (Object.values(found).some(Boolean)) return;
    mutation.mutate(typed, {
      onError: (error) => {
        showErrors(form, findAnswer(error) ?? {});
      },
    });
  };

  return (
    <form noValidate className="grid grid-cols-1 gap-5" onSubmit={submit}>
      <div className={`grid grid-cols-1 gap-5 ${mutation.isPending ? 'opacity-50' : ''}`}>
        {children(errors)}
      </div>
      {mutation.error && !findAnswer(mutation.error) && (
        <Notice kind="error" message={explainFailure(mutation.error, completeAnswers)} />
      )}
      <PrimaryButton type="submit" isBusy={mutation.isPending} busyLabel={busyLabel}>
        {submitLabel}
      </PrimaryButton>
    </form>
  );
}

function explainFailure(error: Error, completeAnswers: string[]): string {
  const { code, status = 0 } = error instanceof RequestError ? error : {};
  if (code && completeAnswers.includes(code)) return error.message;
  const reason =
    code && status >= 500
      ? 'Something went wrong on the server. Its log has the details.'
      : error.message;
  return `${reason} What you typed is still here.`;
}

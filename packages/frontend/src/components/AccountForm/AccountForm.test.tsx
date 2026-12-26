import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { sendForm } from '../../testing/forms.ts';
import { AccountForm } from './AccountForm.tsx';

afterEach(cleanup);

test('sends nothing when something is wrong, even if no field shows it', () => {
  const client = new QueryClient();
  function Form() {
    return (
      <AccountForm
        findErrors={() => ({ email: 'Enter an email' })}
        mutation={useMutation<unknown, Error, { email: string }>({
          mutationFn: () => Promise.resolve(),
        })}
        completeAnswers={[]}
        submitLabel="Send"
        busyLabel="Sending…"
      >
        {() => null}
      </AccountForm>
    );
  }
  render(<Form />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  sendForm({}, 'Send');
  expect(client.isMutating()).toBe(0);
});

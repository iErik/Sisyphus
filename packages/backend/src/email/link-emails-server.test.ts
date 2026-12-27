import { expect, test, vi } from 'vitest';
import { startServer } from '../server.ts';
import { ADA, browserHeaders, captureLog, useAccountsApp } from '../testing/accounts-app.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { startMailServer } from '../testing/mail-server.ts';

// The same database, for an app without a mail server.
const { url, post, ask } = useAccountsApp();

test('without settings for email, says so and refuses to send', async () => {
  const headers = browserHeaders(await post('/auth/setup', ADA));
  const run = async (query: string) => (await (await ask(query, headers)).json()) as unknown;
  expect(await run('{ canEmailLinks }')).toEqual({ data: { canEmailLinks: false } });
  const refused = { errors: [{ extensions: { code: 'EMAIL_NOT_SET_UP' } }] };
  expect(await run('mutation { emailInvite(token: "x", email: "a@example.com") { id } }')).toMatchObject(refused);
  expect(await run('mutation { emailResetLink(token: "x") { id } }')).toMatchObject(refused);
});

test.each([
  ['waits for the answer', false],
  ['has closed the page', true],
])('a link can be emailed after a restart that cut off its email, when the admin %s', async (_, hasLeft) => {
  const readLog = captureLog();
  const headers = { 'content-type': 'application/json', ...browserHeaders(await post('/auth/setup', ADA)) };
  const created = await ask('mutation { createInvite(role: MEMBER) { link } }', headers);
  const { data } = (await created.json()) as { data: { createInvite: { link: string } } };
  const { link } = data.createInvite;
  const body = JSON.stringify({
    query: `mutation { emailInvite(token: "${link.split('#')[1] ?? ''}", email: "grace@example.com") { id } }`,
  });
  await using cleanup = new AsyncDisposableStack();
  const start = async (options?: Parameters<typeof startMailServer>[0]) => {
    const mailServer = await startMailServer(options);
    cleanup.defer(mailServer.close);
    const mail = { ...mailServer.settings, encrypted: false };
    const server = await startServer({ ...AUTH_SETTINGS, databaseUrl: url, port: 0, isDevelopment: false, mail });
    cleanup.defer(server.close);
    const leaving = new AbortController();
    const request = { method: 'POST', headers, body, signal: leaving.signal };
    const sendLink = async () =>
      (await fetch(`http://127.0.0.1:${server.port.toString()}/graphql`, request)).text();
    return { ...server, emails: mailServer.emails, leaving, sendLink };
  };

  const onData = vi.fn();
  const silent = await start({ onData });
  const answer = silent.sendLink().catch(() => 'left');
  await vi.waitFor(() => { expect(onData).toHaveBeenCalled(); });
  if (hasLeft) silent.leaving.abort();
  await silent.close();
  expect(await answer).toMatch(hasLeft ? /^left$/ : /EMAIL_FAILED/);

  const working = await start();
  expect(await working.sendLink()).toContain('"data":{"emailInvite":{"id":');
  expect(working.emails).toMatchObject([{ to: ['grace@example.com'] }]);
  expect(working.emails[0]?.text).toContain(link);
  expect(readLog()).toMatch(/^Invite \S+ could not be emailed by account \S+: Sisyphus is stopping$/m);
  expect(readLog()).toMatch(/^Invite \S+ was emailed by account \S+\.$/m);
  expect(readLog()).not.toMatch(/grace|#/);
}, 15_000);

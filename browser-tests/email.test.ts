import { rootCertificates, setDefaultCACertificates } from 'node:tls';
import { expect } from '@playwright/test';
import { MAIL_SERVER_CERTIFICATE } from '../packages/backend/src/testing/mail-server-certificate.ts';
import { LOGIN, startMailServer } from '../packages/backend/src/testing/mail-server.ts';
import { expectAccessible } from './accessibility.ts';
import { ADA, createAccount, fillInAccount, GRACE, menuButton } from './accounts.ts';
import { test as installationTest } from './installation.ts';

const LABEL = 'Email it (optional)';

interface MailFixtures {
  mailServer: Awaited<ReturnType<typeof startMailServer>>;
}

/** Gives every test a mail server too. Like a real one, it encrypts and wants a login. */
const test = installationTest.extend<MailFixtures>({
  // Playwright reads which fixtures this needs from the braces.
  // eslint-disable-next-line no-empty-pattern
  mailServer: async ({}, use) => {
    const mailServer = await startMailServer({ authOptional: false });
    await use(mailServer);
    await mailServer.close();
  },
  mailSettings: async ({ mailServer: { settings } }, use) => {
    setDefaultCACertificates([...rootCertificates, MAIL_SERVER_CERTIFICATE]);
    await use({
      SMTP_HOST: settings.host,
      SMTP_PORT: settings.port.toString(),
      SMTP_USER: LOGIN.user,
      SMTP_PASSWORD: LOGIN.password,
      SMTP_FROM: settings.from,
    });
    setDefaultCACertificates(rootCertificates);
  },
});

test('emails an invite with the keyboard alone, and its link creates an account', async ({ page, mailServer, browser }) => {
  await createAccount(page);
  await page.goto('/members?invite=true');
  await expect(page.getByRole('dialog', { name: 'Invite someone' })).toBeVisible();
  const { keyboard } = page;
  const focused = page.locator(':focus');
  // In the note, which is optional.
  for (const key of ['Tab', 'Tab', 'Enter']) await keyboard.press(key);
  const dialog = page.getByRole('dialog', { name: 'Your invite link is ready' });
  await expect(focused).toHaveAccessibleName('Invite link');
  const link = await focused.inputValue();
  await expect(dialog.getByRole('button', { name: 'Send' })).toBeVisible();
  await expectAccessible(page);
  for (const key of ['Tab', 'Tab']) await keyboard.press(key);
  await expect(focused).toHaveAccessibleName(LABEL);
  await keyboard.type('noor');
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleDescription(/^Enter a full email address/);
  await expectAccessible(page);

  // The connection breaks.
  await page.route('**/graphql', (route) => route.abort('connectionrefused'));
  await keyboard.type('@example.com');
  await keyboard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(focused).toHaveAccessibleDescription(/^Can’t reach the server/);
  await expectAccessible(page);
  await page.unroute('**/graphql');

  for (const key of ['Tab', 'Enter']) await keyboard.press(key);
  await expect(focused).toHaveText('Sent');
  await expect(dialog.getByLabel(LABEL)).toHaveAccessibleDescription(/^Sent\./);
  await expect(dialog.getByLabel(LABEL)).not.toBeEditable();
  await expectAccessible(page);
  await keyboard.press('Tab');
  await expect(focused).toHaveText('Done');
  await keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(focused).toHaveText('Invite people');

  expect(mailServer.emails).toMatchObject([{ to: ['noor@example.com'], encrypted: true }]);
  const [received = ''] = /http\S+/.exec(mailServer.emails[0]?.text ?? '') ?? [];
  expect(received).toBe(link);
  await using context = await browser.newContext();
  const guest = await context.newPage();
  await guest.goto(received);
  // Not tied to the address that got the email.
  await fillInAccount(guest, GRACE);
  await guest.keyboard.press('Enter');
  await expect(menuButton(guest, GRACE)).toBeVisible();
});

test('emails a reset link to the address of the account, on a small phone', async ({ page, mailServer }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await createAccount(page);
  await page.goto('/members');
  await page.getByRole('button', { name: `Actions for ${ADA.name}` }).click();
  await page.getByRole('menuitem', { name: 'Create reset link' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your reset link' });
  const field = dialog.getByLabel(LABEL);
  await expect(field).toHaveValue(ADA.email);
  await expect(field).not.toBeEditable();
  await expect(field).toHaveAccessibleDescription('The address of your account.');
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByRole('button', { name: 'Sent' })).toBeFocused();
  await expectAccessible(page);
  expect(await dialog.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(false);
  expect(mailServer.emails).toMatchObject([{ to: [ADA.email], encrypted: true }]);
  expect(mailServer.emails[0]?.text).toContain(await dialog.getByLabel('Reset link', { exact: true }).inputValue());
  // Escape closes it too, although nobody copied the link.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

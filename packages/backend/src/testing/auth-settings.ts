import type { AuthSettings } from '../accounts/auth.ts';

export const AUTH_SETTINGS: AuthSettings = {
  publicUrl: 'https://sisyphus.example.com',
  authSecret: 'a-secret-that-only-these-tests-use',
  trustedProxies: [],
};

import type { Account } from './session.ts';

const CHANNEL = 'signed-in-account';

/** Tells the other tabs of this browser who is signed in now and their details, or that nobody is. */
export function tellOtherTabs(account: Account | null): void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(account);
  channel.close();
}

/** Calls `onChange` when another tab tells who is signed in. Returns a function that stops this. */
export function listenToOtherTabs(onChange: (account: Account | null) => void): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = ({ data }: MessageEvent<Account | null>) => {
    onChange(data);
  };
  return () => {
    channel.close();
  };
}

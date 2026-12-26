const CHANNEL = 'signed-in-account';

/** Tells the other tabs of this browser who is signed in now, or that nobody is. */
export function tellOtherTabs(accountId: string | null): void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(accountId);
  channel.close();
}

/** Calls `onChange` when another tab tells who is signed in. Returns a function that stops this. */
export function listenToOtherTabs(onChange: (accountId: string | null) => void): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = ({ data }: MessageEvent<string | null>) => {
    onChange(data);
  };
  return () => {
    channel.close();
  };
}

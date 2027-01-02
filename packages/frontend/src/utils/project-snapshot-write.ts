import type { QueryClient } from '@tanstack/react-query';

const snapshotWrites = new WeakMap<QueryClient, number>();

/** Runs a project cache write whose open counts are a fresh server snapshot, so pending deltas are reapplied. */
export function writeProjectSnapshot(queryClient: QueryClient, write: () => void): void {
  snapshotWrites.set(queryClient, (snapshotWrites.get(queryClient) ?? 0) + 1);
  try {
    write();
  } finally {
    const remaining = (snapshotWrites.get(queryClient) ?? 0) - 1;
    if (remaining > 0) snapshotWrites.set(queryClient, remaining);
    else snapshotWrites.delete(queryClient);
  }
}

/** Whether a project cache write is replacing its data with a fresh server snapshot. */
export function isProjectSnapshotWrite(queryClient: QueryClient): boolean {
  return (snapshotWrites.get(queryClient) ?? 0) > 0;
}

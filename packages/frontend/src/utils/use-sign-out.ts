import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useApi } from './api.ts';
import { endSession, isSigningOut, SIGN_OUT_KEY } from './session.ts';

/** Signs out, once however often someone asks. `onSignOut` runs when the server has done it. */
export function useSignOut(onSignOut: () => void) {
  const api = useApi();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationKey: SIGN_OUT_KEY,
    mutationFn: () => endSession(api, queryClient),
    onSuccess: onSignOut,
  });
  return {
    ...mutation,
    start: () => {
      if (!isSigningOut(queryClient)) mutation.mutate();
    },
  };
}

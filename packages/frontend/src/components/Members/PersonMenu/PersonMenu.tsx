import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { DropdownMenu } from 'radix-ui';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { graphql } from '../../../graphql/index.ts';
import { RequestError, useApi, type Api } from '../../../utils/api.ts';
import { findDeadLinkReason } from '../../../utils/links.ts';
import { listResetLink, resetLinksQuery, unlistResetLink, type ResetLink } from '../../../utils/reset-links.ts';
import { Icon } from '../../Icon/Icon.tsx';
import { OneTimeLink } from '../OneTimeLink/OneTimeLink.tsx';
import { RevokeWindow } from '../RevokeWindow/RevokeWindow.tsx';

const CreateResetLink = graphql(`
  mutation CreateResetLink($email: String!) {
    createResetLink(email: $email) {
      link
      resetLink {
        id
        email
        expiresAt
      }
    }
  }
`);

const RevokeResetLink = graphql(`
  mutation RevokeResetLink($id: ID!) {
    revokeResetLink(id: $id) {
      id
    }
  }
`);

const EmailResetLink = graphql(`
  mutation EmailResetLink($token: String!) {
    emailResetLink(token: $token) {
      id
    }
  }
`);

const ITEM_LOOK = 'rounded-2xl px-3.5 py-2.75 outline-none data-highlighted:bg-menu-highlight';

interface PersonMenuProps {
  person: { name: string; email: string };
  isYou: boolean;
  /** The link that works now, if there is one. */
  resetLink: ResetLink | undefined;
}

/** What an admin can do for someone with an account. */
export function PersonMenu({ person: { name, email }, isYou, resetLink }: PersonMenuProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [revoking, setRevoking] = useState<ResetLink>();
  // Only here, and not in the cache that keeps every answer, so that closing the window forgets the link.
  const [newLink, setNewLink] = useState<string>();

  const refreshLinks = () => queryClient.invalidateQueries(resetLinksQuery(api));
  const createKey = ['create-reset-link', email];
  const create = useMutation({
    mutationKey: createKey,
    mutationFn: async () => {
      const { createResetLink } = await api.query(CreateResetLink, { email });
      // Also when the page is gone by now, so that it's right when someone comes back.
      listResetLink(queryClient, createResetLink.resetLink);
      setNewLink(createResetLink.link);
      setIsOpen(false);
    },
    // If only the answer got lost, the link exists, and someone may want to revoke it.
    onError: refreshLinks,
  });
  // Also true for a request from before someone left the page and came back.
  const isCreating = useIsMutating({ mutationKey: createKey }) > 0;

  const closeWindow = () => {
    // Right away, because nothing on the page can have the focus before. The browser would give it
    // back to the item in the menu, which is gone.
    flushSync(() => {
      setNewLink(undefined);
      setRevoking(undefined);
    });
    buttonRef.current?.focus();
  };

  return (
    <>
      {/* Radix keeps the page still behind a modal menu with a style that the server's security policy blocks. */}
      <DropdownMenu.Root
        modal={false}
        open={isOpen}
        onOpenChange={(shouldOpen) => {
          // Stays open until the server answers, so that it can say why it failed.
          if (create.isPending) return;
          setIsOpen(shouldOpen);
          if (!shouldOpen) create.reset();
        }}
      >
        <DropdownMenu.Trigger
          ref={buttonRef}
          // With the email, because two people can have the same name.
          aria-label={`Actions for ${name}, ${email}`}
          className="grid size-8 place-items-center rounded-full text-muted outline-primary hover:bg-plain-button-hovered focus-visible:outline-2 data-[state=open]:bg-plain-button-hovered"
        >
          <Icon name="more" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content
          align="end"
          alignOffset={4}
          className="z-10 grid w-55 gap-0.5 rounded-3xl border border-menu-line bg-menu p-2 shadow-menu outline-none"
        >
          <DropdownMenu.Item
            className={ITEM_LOOK}
            onSelect={(event) => {
              event.preventDefault();
              // Asks the cache, because a second press can come before the page shows the first one.
              // A second link would stop the first from working.
              if (queryClient.isMutating({ mutationKey: createKey }) === 0) create.mutate();
            }}
          >
            {isCreating ? 'Creating reset link…' : `${resetLink ? 'Replace' : 'Create'} reset link`}
            {/* Inside the item, because a menu can only hold items. */}
            {create.error && (
              <span role="alert" className="block text-xs text-danger">
                {create.error.message}
              </span>
            )}
          </DropdownMenu.Item>
          {resetLink && (
            <DropdownMenu.Item
              disabled={isCreating}
              className={ITEM_LOOK}
              onSelect={() => {
                setRevoking(resetLink);
              }}
            >
              Revoke reset link
            </DropdownMenu.Item>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
      {newLink && (
        <OneTimeLink
          title={isYou ? 'Your reset link' : `Reset link for ${name}`}
          description={
            isYou
              ? 'It works once, for 24 hours. Your current password keeps working until you set a new one.'
              : 'Send it to them. It works once, for 24 hours. Their current password keeps working until they set a new one.'
          }
          label="Reset link"
          link={newLink}
          email={{
            address: email,
            help: `The address of ${isYou ? 'your' : 'their'} account.`,
            // The server knows the address, and takes no other.
            send: (token) => api.query(EmailResetLink, { token }),
            onFailed: () => void refreshLinks(),
          }}
          onClose={closeWindow}
        />
      )}
      {revoking && (
        <RevokeWindow
          title="Revoke this reset link?"
          description={
            isYou
              ? 'Your link stops working right away. Your current password keeps working.'
              : `${name}’s link stops working right away. Their current password keeps working.`
          }
          buttonLabel="Revoke link"
          onRevoke={() => revokeResetLink(api, revoking.id)}
          onDead={() => {
            unlistResetLink(queryClient, revoking.id);
          }}
          onClose={closeWindow}
        />
      )}
    </>
  );
}

async function revokeResetLink(api: Api, id: string): Promise<void> {
  try {
    await api.query(RevokeResetLink, { id });
  } catch (error) {
    if (!(error instanceof RequestError) || findDeadLinkReason(error) !== 'REVOKED') throw error;
    // Unlike an invite, this doesn't count as done: the account can have another link that works.
    const message = 'This link was already revoked or replaced. If there’s a newer one, it still works.';
    throw new RequestError(error.failure, message, { code: error.code });
  }
}

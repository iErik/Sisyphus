import { useRef, useState } from 'react';
import { copyText } from '../../../utils/copy-text.ts';
import { Button } from '../../Button/Button.tsx';
import { Icon } from '../../Icon/Icon.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { SmallWindow } from '../../SmallWindow/SmallWindow.tsx';
import { EmailLink, type LinkEmail } from '../EmailLink/EmailLink.tsx';

interface OneTimeLinkProps {
  title: string;
  description: string;
  /** Names the field with the link, for screen readers. */
  label: string;
  link: string;
  /** How to email the link, on servers that can. */
  email: LinkEmail;
  onClose: () => void;
}

/** A window with a link that nobody can see again. Until it's copied or emailed, only "Done" closes the window. */
export function OneTimeLink({ title, description, label, link, email, onClose }: OneTimeLinkProps) {
  const fieldRef = useRef<HTMLInputElement>(null);
  const [copying, setCopying] = useState<'not-yet' | 'done' | 'failed'>('not-yet');
  const [emailing, setEmailing] = useState<'not-yet' | 'busy' | 'done'>('not-yet');
  const isCopied = copying === 'done';
  const isShared = isCopied || emailing === 'done';
  // Or nobody would learn that the email failed.
  const isBusy = emailing === 'busy';
  const copy = async () => {
    if (fieldRef.current) setCopying((await copyText(fieldRef.current)) ? 'done' : 'failed');
  };
  return (
    <SmallWindow title={title} description={description} staysOpen={isBusy || !isShared} onClose={onClose}>
      <div className="mt-5 flex h-11 items-center gap-2 rounded-2xl field-box pr-1.5 pl-3.75 has-[input:focus]:border-primary has-[input:focus]:bg-input-focused">
        <input
          ref={fieldRef}
          readOnly
          aria-label={label}
          value={link}
          className="min-w-0 flex-1 text-ellipsis outline-none"
          // Ready for copying by hand, also as soon as the window opens.
          onFocus={({ currentTarget: field }) => {
            field.select();
          }}
          onCopy={({ currentTarget: field }) => {
            const { selectionStart, selectionEnd } = field;
            if (selectionStart === 0 && selectionEnd === link.length) setCopying('done');
          }}
        />
        <button
          type="button"
          className={`flex h-8 items-center gap-1.5 rounded-xl px-3.5 outline-offset-2 outline-primary focus-visible:outline-2 ${isCopied ? 'bg-field-button font-semibold' : 'white-button'}`}
          onClick={() => void copy()}
        >
          {isCopied && <Icon name="check" />}
          {isCopied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p role="status" className="sr-only">
        {isCopied && 'The link is copied.'}
      </p>
      <div className="mt-3 grid gap-3">
        <Notice kind="info" message="This link is shown only once. Copy it before you close this window." />
        {copying === 'failed' && (
          <Notice kind="error" message="Your browser didn’t copy it. The link is selected, so copy it with your keyboard." />
        )}
      </div>
      <EmailLink {...email} link={link} onChange={setEmailing} />
      <div className="mt-7 flex justify-end">
        <Button
          look={isShared ? 'main' : 'secondary'}
          isBusy={isBusy}
          onClick={() => {
            if (!isBusy) onClose();
          }}
        >
          Done
        </Button>
      </div>
    </SmallWindow>
  );
}

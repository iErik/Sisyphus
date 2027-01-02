import type { GfmFormat } from '@milkdown/kit/preset/gfm';
import { DropdownMenu, Popover } from 'radix-ui';
import { useId, useRef, useState, type KeyboardEvent, type ReactNode, type SyntheticEvent } from 'react';
import { toSafeAddress } from '../../../../utils/safe-address.ts';
import { Button } from '../../../Button/Button.tsx';
import { FieldNote } from '../../../FieldNote/FieldNote.tsx';
import { Icon } from '../../../Icon/Icon.tsx';

export type FormatCommand =
  | 'strong'
  | 'emphasis'
  | 'strikethrough'
  | 'inlineCode'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'blockquote'
  | 'codeBlock';

type HeadingLevel = 1 | 2 | 3;
type ToolbarControl = 'heading' | 'link' | FormatCommand;

interface FormattingBarProps {
  format: GfmFormat;
  isDisabled: boolean;
  /** A command must leave the focus in the editor when it finishes. */
  onFocusEditor: () => void;
  onHeading: (level: HeadingLevel | null) => void;
  onCommand: (command: FormatCommand) => void;
  onSetLink: (address: string) => void;
  onRemoveLink: () => void;
}

const BUTTON = 'relative grid size-7 shrink-0 place-content-center rounded-[10px] outline-primary focus-visible:outline-2 disabled:text-disabled';
const buttonClass = (active: boolean, isDisabled: boolean) =>
  `${BUTTON} ${active ? 'bg-hover text-primary' : isDisabled ? 'text-disabled' : 'text-muted hover:bg-hover hover:text-primary'}`;
const SEPARATOR = <span aria-hidden="true" className="mx-0.5 h-4.5 w-px shrink-0 bg-line" />;

const SIMPLE_BUTTONS: Array<{ command: FormatCommand; label: string; icon: 'bold' | 'italic' | 'strikethrough' | 'code' | 'bulletedList' | 'numberedList' | 'checklist' | 'quote' | 'codeBlock' }> = [
  { command: 'strong', label: 'Bold', icon: 'bold' },
  { command: 'emphasis', label: 'Italic', icon: 'italic' },
  { command: 'strikethrough', label: 'Strikethrough', icon: 'strikethrough' },
  { command: 'inlineCode', label: 'Code', icon: 'code' },
];

const LIST_BUTTONS: typeof SIMPLE_BUTTONS = [
  { command: 'bulletList', label: 'Bulleted list', icon: 'bulletedList' },
  { command: 'orderedList', label: 'Numbered list', icon: 'numberedList' },
  { command: 'taskList', label: 'Checklist', icon: 'checklist' },
];

const BLOCK_BUTTONS: typeof SIMPLE_BUTTONS = [
  { command: 'blockquote', label: 'Quote', icon: 'quote' },
  { command: 'codeBlock', label: 'Code block', icon: 'codeBlock' },
];

const HEADINGS: Array<{ level: HeadingLevel | null; label: string }> = [
  { level: null, label: 'Paragraph' },
  { level: 1, label: 'Heading 1' },
  { level: 2, label: 'Heading 2' },
  { level: 3, label: 'Heading 3' },
];

/** The formatting controls above the rich editor, with headings and link editing. */
export function FormattingBar(props: FormattingBarProps) {
  // A change to disabled starts with fresh controls, closing any open menu or popover.
  return <FormattingBarContent key={props.isDisabled ? 'disabled' : 'enabled'} {...props} />;
}

function FormattingBarContent({ format, isDisabled, onFocusEditor, onHeading, onCommand, onSetLink, onRemoveLink }: FormattingBarProps) {
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [tabStop, setTabStop] = useState<ToolbarControl>('heading');
  const [headingOpen, setHeadingOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [portalContainer, setPortalContainer] = useState<HTMLElement>(() => document.body);
  const [linkValue, setLinkValue] = useState('');
  const [linkError, setLinkError] = useState<string>();
  const linkInputRef = useRef<HTMLInputElement>(null);
  const restoreEditorRef = useRef(false);
  const restoreEditorAfterHeadingRef = useRef(false);
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const findPortalContainer = () => toolbarRef.current?.closest('dialog') ?? document.body;
  const active: Record<FormatCommand, boolean> = {
    strong: format.strong,
    emphasis: format.emphasis,
    strikethrough: format.strikethrough,
    inlineCode: format.inlineCode,
    bulletList: format.list === 'bullet',
    orderedList: format.list === 'ordered',
    taskList: format.list === 'task',
    blockquote: format.blockquote,
    codeBlock: format.block === 'code_block',
  };
  const headingActive = format.headingLevel !== null;
  const linkActive = format.link !== null;

  const press = (command: FormatCommand) => {
    if (!isDisabled) onCommand(command);
  };

  const changeLinkOpen = (opens: boolean) => {
    if (opens && isDisabled) return;
    if (opens) {
      setPortalContainer(findPortalContainer());
      setLinkValue(format.link?.href ?? '');
      setLinkError(undefined);
    }
    setLinkOpen(opens);
  };

  const submitLink = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isDisabled) return;
    const address = toSafeAddress(linkValue.trim());
    if (!address) {
      setLinkError('Use an http, https or mailto address.');
      return;
    }
    restoreEditorRef.current = true;
    setLinkError(undefined);
    setLinkOpen(false);
    onSetLink(address);
  };

  const removeLink = () => {
    if (isDisabled) return;
    restoreEditorRef.current = true;
    setLinkOpen(false);
    onRemoveLink();
  };

  const onToolbarKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.target as Node)) return;
    const { key } = event;
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
    const controls = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const current = document.activeElement instanceof HTMLButtonElement ? controls.indexOf(document.activeElement) : -1;
    if (current === -1) return;
    const next = key === 'Home'
      ? 0
      : key === 'End'
        ? controls.length - 1
        : (current + (key === 'ArrowLeft' ? -1 : 1) + controls.length) % controls.length;
    event.preventDefault();
    controls[next]?.focus();
  };

  const chooseHeading = (value: string) => {
    if (value === 'paragraph') {
      restoreEditorAfterHeadingRef.current = true;
      setHeadingOpen(false);
      onHeading(null);
      return;
    }
    const match = /^heading-([123])$/.exec(value);
    if (!match) return;
    restoreEditorAfterHeadingRef.current = true;
    setHeadingOpen(false);
    onHeading(Number(match[1]) as HeadingLevel);
  };

  const formatButton = (command: FormatCommand) => {
    const entry = [...SIMPLE_BUTTONS, ...LIST_BUTTONS, ...BLOCK_BUTTONS].find((one) => one.command === command);
    if (!entry) return null;
    return (
      <button
        key={entry.command}
        type="button"
        aria-label={entry.label}
        aria-pressed={active[entry.command]}
        disabled={isDisabled}
        tabIndex={tabStop === entry.command ? 0 : -1}
        onFocus={() => { setTabStop(entry.command); }}
        onMouseDown={(event) => { event.preventDefault(); }}
        onClick={() => { press(entry.command); }}
        className={buttonClass(active[entry.command], isDisabled)}
      >
        <ToolbarIcon kind={entry.icon} />
        {active[entry.command] && <ActiveLine />}
      </button>
    );
  };

  const headingValue = format.block === 'paragraph'
    ? 'paragraph'
    : format.headingLevel !== null
      ? `heading-${format.headingLevel.toString()}`
      : 'none';
  const extraHeading = format.headingLevel !== null && format.headingLevel > 3 ? format.headingLevel : undefined;

  return (
    <div ref={toolbarRef} role="toolbar" aria-label="Formatting" className="flex min-w-0 items-center overflow-x-auto px-1 py-2 scrollbar-quiet" onKeyDown={onToolbarKeyDown}>
      <DropdownMenu.Root
        modal={false}
        open={headingOpen}
        onOpenChange={(opens) => {
          if (opens && isDisabled) return;
          if (opens) setPortalContainer(findPortalContainer());
          setHeadingOpen(opens);
        }}
      >
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label="Heading"
            aria-pressed={headingActive}
            disabled={isDisabled}
            tabIndex={tabStop === 'heading' ? 0 : -1}
            onFocus={() => { setTabStop('heading'); }}
            className={buttonClass(headingActive, isDisabled)}
          >
            <ToolbarIcon kind="heading" />
            {headingActive && <ActiveLine />}
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal container={portalContainer}>
          <DropdownMenu.Content
            align="start"
            sideOffset={6}
            collisionPadding={8}
            onCloseAutoFocus={(event) => {
              if (!restoreEditorAfterHeadingRef.current) return;
              event.preventDefault();
              restoreEditorAfterHeadingRef.current = false;
              onFocusEditor();
            }}
            className="z-10 grid w-48 gap-0.5 rounded-[20px] glass-menu p-2 outline-none"
          >
            <DropdownMenu.RadioGroup value={headingValue} onValueChange={chooseHeading} className="grid gap-0.5">
              {HEADINGS.map(({ level, label }) => (
                <DropdownMenu.RadioItem
                  key={label}
                  value={level === null ? 'paragraph' : `heading-${level.toString()}`}
                  className="flex h-9 items-center justify-between rounded-[12px] px-2.5 text-sm outline-none data-highlighted:bg-menu-highlight data-disabled:text-disabled"
                >
                  <span>{label}</span>
                  <DropdownMenu.ItemIndicator>
                    <Icon name="check" />
                  </DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              ))}
              {extraHeading !== undefined && (
                <DropdownMenu.RadioItem
                  value={`heading-${extraHeading.toString()}`}
                  disabled
                  className="flex h-9 items-center justify-between rounded-[12px] px-2.5 text-sm outline-none data-highlighted:bg-menu-highlight data-disabled:text-disabled"
                >
                  <span>Heading {extraHeading}</span>
                  <DropdownMenu.ItemIndicator>
                    <Icon name="check" />
                  </DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              )}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {SEPARATOR}
      {SIMPLE_BUTTONS.map(({ command }) => formatButton(command))}
      <Popover.Root modal={false} open={linkOpen} onOpenChange={changeLinkOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label="Link"
            aria-pressed={linkActive}
            disabled={isDisabled}
            tabIndex={tabStop === 'link' ? 0 : -1}
            onFocus={() => { setTabStop('link'); }}
            className={buttonClass(linkActive, isDisabled)}
          >
            <ToolbarIcon kind="link" />
            {linkActive && <ActiveLine />}
          </button>
        </Popover.Trigger>
        <Popover.Portal container={portalContainer}>
          <Popover.Content
            align="start"
            sideOffset={6}
            collisionPadding={8}
            aria-label="Link"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              linkInputRef.current?.focus();
              linkInputRef.current?.select();
            }}
            onCloseAutoFocus={(event) => {
              if (restoreEditorRef.current) {
                event.preventDefault();
                restoreEditorRef.current = false;
                onFocusEditor();
              }
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) {
                if (event.key === 'Enter') event.preventDefault();
                return;
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                setLinkOpen(false);
              }
            }}
            className="z-10 w-80 max-w-(--radix-popover-content-available-width) rounded-[22px] glass-menu p-4 outline-none"
          >
            <form className="grid gap-3" onSubmit={submitLink}>
              <div className="grid gap-1.5">
                <label htmlFor={inputId} className="text-xs text-muted">Link address</label>
                <input
                  id={inputId}
                  ref={linkInputRef}
                  type="text"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={linkError !== undefined}
                  aria-describedby={linkError ? errorId : undefined}
                  placeholder="https://example.com"
                  disabled={isDisabled}
                  value={linkValue}
                  onChange={(event) => {
                    setLinkValue(event.target.value);
                    setLinkError(undefined);
                  }}
                  className={`h-9 w-full min-w-0 rounded-[14px] px-3.25 text-sm outline-none ${linkError ? 'field-box-error' : 'field-box'}`}
                />
                <FieldNote id={errorId} help={undefined} error={linkError} />
              </div>
              <div className="flex items-center justify-between gap-2">
                {format.link ? (
                  <Button look="secondary" disabled={isDisabled} onClick={removeLink}>Remove link</Button>
                ) : <span />}
                <div className="flex items-center gap-2">
                  <Button look="secondary" disabled={isDisabled} onClick={() => { setLinkOpen(false); }}>Cancel</Button>
                  <Button look="main" type="submit" disabled={isDisabled}>{format.link ? 'Update link' : 'Add link'}</Button>
                </div>
              </div>
            </form>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {SEPARATOR}
      {LIST_BUTTONS.map(({ command }) => formatButton(command))}
      {SEPARATOR}
      {BLOCK_BUTTONS.map(({ command }) => formatButton(command))}
    </div>
  );
}

function ActiveLine() {
  return <span aria-hidden="true" className="absolute inset-x-1.5 bottom-0.5 h-px bg-primary" />;
}

type IconKind = 'heading' | 'bold' | 'italic' | 'strikethrough' | 'code' | 'link' | 'bulletedList' | 'numberedList' | 'checklist' | 'quote' | 'codeBlock';

function ToolbarIcon({ kind }: { kind: IconKind }) {
  if (kind === 'heading') return <span aria-hidden="true" className="text-[13px] leading-none font-medium">H</span>;
  if (kind === 'bold') return <span aria-hidden="true" className="text-[13px] leading-none font-bold">B</span>;
  if (kind === 'italic') return <span aria-hidden="true" className="font-serif text-[15px] leading-none italic">I</span>;
  if (kind === 'strikethrough') {
    return (
      <span aria-hidden="true" className="relative text-[13px] leading-none">
        S
        <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-current" />
      </span>
    );
  }
  if (kind === 'link') return <Icon name="link" />;
  if (kind === 'bulletedList') return <LineIcon kind="bullets" />;
  if (kind === 'numberedList') return <LineIcon kind="numbers" />;
  if (kind === 'checklist') return <LineIcon kind="checks" />;
  if (kind === 'code') return <AngleIcon />;
  if (kind === 'quote') return <LineIcon kind="quote" />;
  return <CodeBlockIcon />;
}

function ToolbarSvg({ children }: { children: ReactNode }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

function AngleIcon() {
  return (
    <ToolbarSvg>
      <path d="M5.75 4.5 2.5 8l3.25 3.5M10.25 4.5 13.5 8l-3.25 3.5" />
    </ToolbarSvg>
  );
}

function LineIcon({ kind }: { kind: 'bullets' | 'numbers' | 'checks' | 'quote' }) {
  if (kind === 'quote') {
    return (
      <ToolbarSvg>
        <path d="M4 3.5v9M7.5 5h5M7.5 8h4M7.5 11h5" />
      </ToolbarSvg>
    );
  }
  if (kind === 'checks') {
    return (
      <ToolbarSvg>
        <path d="m2.5 4.25 1.25 1.25 2-2M8 4.25h5.5M2.5 9.25l1.25 1.25 2-2M8 9.25h5.5" />
      </ToolbarSvg>
    );
  }
  if (kind === 'bullets') {
    return (
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0" fill="currentColor">
        <circle cx="3" cy="4.25" r="1" />
        <circle cx="3" cy="8" r="1" />
        <circle cx="3" cy="11.75" r="1" />
        <rect x="6" y="3.75" width="7.5" height="1" rx="0.5" />
        <rect x="6" y="7.5" width="7.5" height="1" rx="0.5" />
        <rect x="6" y="11.25" width="7.5" height="1" rx="0.5" />
      </svg>
    );
  }
  return (
    <ToolbarSvg>
      <path d="M6.5 4.25h7M6.5 8h7M6.5 11.75h7M2.5 4.25h.7M2.5 8h.4M2.5 11.75h1" />
    </ToolbarSvg>
  );
}

function CodeBlockIcon() {
  return (
    <ToolbarSvg>
      <rect x="2.25" y="3" width="11.5" height="10" rx="2" />
      <path d="M6.25 6 4.5 8l1.75 2M9.75 6 11.5 8l-1.75 2" />
    </ToolbarSvg>
  );
}

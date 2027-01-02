import { Popover } from 'radix-ui';
import { useCallback, useId, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { Icon } from '../Icon/Icon.tsx';

export interface PickerOption<Value extends string | null = string> {
  value: Value;
  label: string;
  /** Shown under the label, such as an email to tell people with the same name apart. */
  detail?: string | undefined;
  /** A short tag at the end of the row, such as “You”. */
  note?: string | undefined;
  /** Shown before the label, such as a status dot or avatar. */
  icon?: ReactNode;
  /** Other text that a search matches, such as an email. */
  keywords?: readonly string[] | undefined;
  /** What screen readers say instead of the visible label, if that says less, such as “High priority”. */
  accessibleName?: string | undefined;
}

interface PickerProps<Value extends string | null> {
  /** What it changes, such as “Change status”. Also labels the search field. */
  label: string;
  /** What one option is called, such as “status”, for the message when nothing matches. */
  subject: string;
  options: readonly PickerOption<Value>[];
  /** The current value, which is marked as selected. */
  value: Value;
  onChoose: (value: Value) => void;
  /** The button that opens the picker. */
  trigger: ReactElement;
  /** The keys that open this picker elsewhere, such as “S”, shown as a badge. */
  shortcut?: string | undefined;
  /** Makes the message for a search that finds nothing, if the default doesn't fit. */
  noMatchMessage?: ((search: string) => string) | undefined;
}

/**
 * One shared picker: a search field, its options, and the current choice marked. It knows nothing
 * about issues or any other thing it chooses between. The search field keeps the focus; the arrow
 * keys move the focused option, Enter chooses it, and Escape closes only the picker.
 */
export function Picker<Value extends string | null>({
  label,
  subject,
  options,
  value,
  onChoose,
  trigger,
  shortcut,
  noMatchMessage,
}: PickerProps<Value>) {
  const listId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [focusedOverride, setFocusedOverride] = useState<number>();
  const [portalContainer, setPortalContainer] = useState<HTMLElement>(() => document.body);
  const anchorRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const query = search.trim();
  const wanted = query.toLowerCase();
  const found = wanted === '' ? options : options.filter((option) => searchable(option).includes(wanted));
  const selectedIndex = found.findIndex((option) => Object.is(option.value, value));
  // Without a search, starts at the current choice. With one, starts at the first match.
  const initialFocusedIndex = wanted === '' && selectedIndex >= 0 ? selectedIndex : 0;
  const focusedIndex = found.length === 0 ? -1 : Math.min(focusedOverride ?? initialFocusedIndex, found.length - 1);
  const focusedOptionId = focusedIndex >= 0 ? `${listId}-${focusedIndex.toString()}` : undefined;
  const noMatch =
    noMatchMessage?.(query) ?? (wanted === '' ? `No ${subject} to choose.` : `No ${subject} matches “${query}”.`);
  const scrollIntoView = useCallback((node: HTMLButtonElement | null) => {
    if (node) node.scrollIntoView({ block: 'nearest' });
  }, []);

  const changeOpen = (opens: boolean) => {
    if (opens) {
      // The popup has to stay inside a native dialog while that is open, or it lies behind it.
      setPortalContainer(anchorRef.current?.closest('dialog') ?? document.body);
      setSearch('');
      setFocusedOverride(undefined);
    }
    setIsOpen(opens);
  };

  const choose = (option: PickerOption<Value>) => {
    setIsOpen(false);
    if (!Object.is(option.value, value)) onChoose(option.value);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // The arrow keys and Enter also choose words while someone types in some languages.
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setIsOpen(false);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (found.length === 0) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setFocusedOverride((focusedIndex + step + found.length) % found.length);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const option = found[focusedIndex];
      if (option) choose(option);
    }
  };

  return (
    <Popover.Root modal={false} open={isOpen} onOpenChange={changeOpen}>
      <div ref={anchorRef} className="contents">
        <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      </div>
      <Popover.Portal container={portalContainer}>
        <Popover.Content
          align="start"
          sideOffset={8}
          collisionPadding={8}
          aria-label={label}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            searchRef.current?.focus();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') event.stopPropagation();
          }}
          className="z-10 flex max-h-(--radix-popover-content-available-height) w-80 max-w-(--radix-popover-content-available-width) flex-col rounded-[24px] glass-menu p-2 outline-none"
        >
          <div className="mb-1 flex h-10 items-center gap-2.5 rounded-[16px] px-3 text-muted field-box">
            <Icon name="search" />
            <input
              ref={searchRef}
              role="combobox"
              aria-label={label}
              aria-expanded={found.length > 0}
              aria-controls={found.length > 0 ? listId : undefined}
              aria-activedescendant={focusedOptionId}
              aria-autocomplete="list"
              autoComplete="off"
              placeholder={label}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setFocusedOverride(undefined);
              }}
              onKeyDown={onKeyDown}
              className="h-full min-w-0 flex-1 text-primary outline-none placeholder:text-muted"
            />
            {shortcut && (
              <kbd
                aria-hidden="true"
                className="grid h-5 min-w-5 shrink-0 place-items-center rounded-[6px] border border-input-line bg-field px-1 text-xs text-muted"
              >
                {shortcut}
              </kbd>
            )}
          </div>
          <div className="min-h-0 overflow-y-auto scrollbar-quiet">
            <p role="status" className={found.length === 0 ? 'px-3.5 py-2.5 text-xs text-muted' : 'sr-only'}>
              {found.length === 0 ? noMatch : ''}
            </p>
            {found.length > 0 && (
              <div role="listbox" id={listId} aria-label={label}>
                {found.map((option, index) => {
                  const isSelected = index === selectedIndex;
                  return (
                    <button
                      key={`${String(option.value)}-${index.toString()}`}
                      ref={index === focusedIndex ? scrollIntoView : undefined}
                      id={`${listId}-${index.toString()}`}
                      type="button"
                      role="option"
                      aria-label={option.accessibleName}
                      tabIndex={-1}
                      aria-selected={isSelected}
                      onPointerMove={() => {
                        setFocusedOverride(index);
                      }}
                      onMouseDown={(event) => {
                        // Keeps the focus in the search field.
                        event.preventDefault();
                      }}
                      onClick={() => {
                        choose(option);
                      }}
                      className={`flex min-h-10 w-full items-center gap-2.5 rounded-[16px] px-3 py-1.5 text-left outline-primary ${
                        index === focusedIndex ? 'outline-2 -outline-offset-2' : 'outline-none'
                      } ${isSelected ? 'font-semibold' : ''}`}
                    >
                      {option.icon && <span className="flex shrink-0 items-center">{option.icon}</span>}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{option.label}</span>
                        {option.detail && (
                          <span className="block truncate text-xs font-normal text-muted">{option.detail}</span>
                        )}
                      </span>
                      {option.note && (
                        <span className="shrink-0 text-xs font-normal text-muted">{option.note}</span>
                      )}
                      {isSelected && <Icon name="check" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function searchable(option: PickerOption<string | null>): string {
  return [option.label, option.detail ?? '', option.note ?? '', option.accessibleName ?? '', ...(option.keywords ?? [])].join(' ').toLowerCase();
}

import { ISSUE_LIMITS, issueDetails } from '@sisyphus/shared';
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { Button } from '../../Button/Button.tsx';
import { FieldNote } from '../../FieldNote/FieldNote.tsx';
import { Notice } from '../../Notice/Notice.tsx';

type EditorModule = typeof import('./MilkdownDescription.tsx');
type Loaded = 'loading' | 'failed' | { module: EditorModule; rich: boolean };

const IS_APPLE = /Mac|iPhone|iPad|iPod/.test(navigator.platform);
const SHORTCUT = IS_APPLE ? '⌘↵' : 'Ctrl+Enter';
const PROBLEM = `Use up to ${ISSUE_LIMITS.description.max.toLocaleString('en-US')} characters, without control characters other than line breaks and tabs.`;

const CONTENT_LOOK = [
  'min-h-48 outline-none',
  '[&_>_*+*]:mt-3 [&_p]:leading-[1.55]',
  '[&_h1]:text-[22px]/7 [&_h1]:font-medium [&_h2]:text-[17px]/[23px] [&_h2]:font-medium [&_h3]:text-sm [&_h3]:font-semibold [&_h4]:text-sm [&_h4]:font-semibold [&_h5]:text-sm [&_h5]:font-semibold [&_h6]:text-sm [&_h6]:font-semibold',
  '[&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-1 [&_ul_ul]:list-[circle]',
  '[&_blockquote]:border-l-2 [&_blockquote]:border-quote-line [&_blockquote]:pl-3.5 [&_blockquote]:text-muted',
  '[&_pre]:overflow-x-auto [&_pre]:rounded-[14px] [&_pre]:border [&_pre]:border-line [&_pre]:bg-field [&_pre]:p-3.5 [&_code]:font-mono [&_code]:text-code',
  '[&_a]:text-primary [&_a]:underline [&_a]:underline-offset-3',
  '[&_table]:my-2 [&_table]:w-full [&_table]:text-left [&_td]:border [&_td]:border-line [&_td]:p-2 [&_th]:border [&_th]:border-line [&_th]:p-2',
].join(' ');

export interface DescriptionEditorProps {
  /** The description or unsaved draft to start from. It is read once when the editor opens. */
  initialText: string;
  /** Nothing can be edited or saved, such as in an archived project or without a connection. */
  isDisabled?: boolean;
  /** Called with every change, so that the parent can keep unsaved text. */
  onChange?: (text: string) => void;
  /** Saves the text. A rejection keeps the editor open and shows its message. */
  onSave: (text: string) => Promise<void>;
  /** Leaves the editor without discarding unsaved text, such as Escape when nothing changed. */
  onClose: () => void;
  /** Throws the text away, as Cancel does. */
  onCancel: () => void;
}

/** Edits a description in Markdown. Milkdown and its safety check load only when this mounts. */
export function DescriptionEditor({
  initialText,
  isDisabled = false,
  onChange,
  onSave,
  onClose,
  onCancel,
}: DescriptionEditorProps) {
  const [startingText] = useState(initialText);
  const [text, setText] = useState(initialText);
  const [loaded, setLoaded] = useState<Loaded>('loading');
  const [attempt, setAttempt] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string>();
  const noteId = useId();
  const problemId = `${noteId}-problem`;

  useEffect(() => {
    let active = true;
    void import('./MilkdownDescription.tsx')
      .then(async (module) => {
        const rich = await module.canEditInMilkdown(startingText);
        if (active) setLoaded({ module, rich });
      })
      .catch(() => {
        if (active) setLoaded('failed');
      });
    return () => {
      active = false;
    };
  }, [attempt, startingText]);

  const change = (value: string) => {
    setText(value);
    setError(undefined);
    onChange?.(value);
  };
  const isChanged = text !== startingText;
  const problem = issueDetails.shape.description.safeParse(text).success ? undefined : PROBLEM;

  const save = async () => {
    if (!isChanged || isSaving || isDisabled || problem) return;
    setIsSaving(true);
    setError(undefined);
    try {
      await onSave(text);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The description couldn’t be saved.');
    } finally {
      setIsSaving(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!isChanged) onClose();
      return;
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.stopPropagation();
      void save();
    }
  };

  const actions = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-muted">
        <kbd className="font-mono">{SHORTCUT}</kbd> to save
      </p>
      <div className="flex items-center gap-2">
        <Button look="secondary" onClick={onCancel} isBusy={isSaving} disabled={isSaving}>
          Cancel
        </Button>
        <Button
          look="main"
          onClick={() => void save()}
          isBusy={!isChanged || isSaving || isDisabled || problem !== undefined}
          disabled={!isChanged || isSaving || isDisabled || problem !== undefined}
        >
          {isSaving ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
  );

  return (
    <div role="group" aria-label="Edit description" className="grid gap-3" onKeyDownCapture={onKeyDown}>
      {loaded === 'loading' && (
        <div className="grid gap-3 rounded-[22px] border border-input-line bg-input p-4">
          <p role="status" className="text-muted">
            Loading the editor…
          </p>
        </div>
      )}
      {loaded === 'failed' && (
        <div className="grid gap-3">
          <Notice kind="error" message="The editor couldn’t be loaded." />
          <div className="flex gap-2">
            <Button
              look="secondary"
              onClick={() => {
                setLoaded('loading');
                setAttempt((current) => current + 1);
              }}
            >
              Try again
            </Button>
            <Button look="secondary" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {typeof loaded === 'object' && (
        <div className="grid gap-4 rounded-[22px] border border-input-line bg-input p-4 focus-within:border-primary">
          {loaded.rich ? (
            <div className={CONTENT_LOOK}>
              <loaded.module.MilkdownDescription
                text={startingText}
                isDisabled={isDisabled}
                onChange={change}
                onUnavailable={() => {
                  setLoaded('failed');
                }}
              />
            </div>
          ) : (
            <>
              <p id={noteId} className="text-xs text-muted">
                This Markdown is shown as plain text because the editor would change its meaning.
              </p>
              <textarea
                aria-label="Description"
                aria-describedby={problem ? `${noteId} ${problemId}` : noteId}
                aria-invalid={problem !== undefined}
                autoFocus
                readOnly={isDisabled}
                value={text}
                onChange={(event) => {
                  change(event.target.value);
                }}
                className="field-box min-h-48 w-full resize-y rounded-[14px] px-3.5 py-3 text-[14.5px]/[1.55] font-medium wrap-anywhere outline-none scrollbar-quiet"
              />
            </>
          )}
          {problem && <FieldNote id={problemId} help={undefined} error={problem} />}
          {error && <Notice kind="error" message={error} />}
          {actions}
        </div>
      )}
    </div>
  );
}

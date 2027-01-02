import type { Ctx } from '@milkdown/kit/ctx';
import { defaultValueCtx, Editor, EditorStatus, editorStateCtx, editorViewCtx, editorViewOptionsCtx, parserCtx, rootCtx } from '@milkdown/kit/core';
import { clipboard } from '@milkdown/kit/plugin/clipboard';
import { history } from '@milkdown/kit/plugin/history';
import { listener, listenerConfigCtx, listenerCtx } from '@milkdown/kit/plugin/listener';
import {
  codeBlockSchema,
  commonmark,
  createCodeBlockCommand,
  imageSchema,
  linkSchema,
  removeLinkCommand,
  setLinkCommand,
  toggleBlockquoteCommand,
  toggleBulletListCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleOrderedListCommand,
  toggleStrongCommand,
  turnIntoTextCommand,
  updateLinkCommand,
  wrapInHeadingCommand,
} from '@milkdown/kit/preset/commonmark';
import { getGfmFormat, gfm, tableCellSchema, tableHeaderSchema, taskCheckboxPlugin, toggleStrikethroughCommand, toggleTaskListCommand, type GfmFormat } from '@milkdown/kit/preset/gfm';
import type { DOMOutputSpec, Node as ProseNode } from '@milkdown/kit/prose/model';
import { AllSelection, Selection, TextSelection } from '@milkdown/kit/prose/state';
import { callCommand } from '@milkdown/kit/utils';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { toSafeAddress } from '../../../../utils/safe-address.ts';
import { FormattingBar, type FormatCommand } from '../FormattingBar/FormattingBar.tsx';
import { canEditInMilkdown } from '../MarkdownSafety.ts';

export { canEditInMilkdown };

const attrText = (attrs: Record<string, unknown>, name: string): string => {
  const value = attrs[name];
  return typeof value === 'string' ? value : '';
};

const linkAttributes = (address: string) => ({
  href: address,
  ...(address.startsWith('mailto:') ? {} : { target: '_blank', rel: 'noreferrer' }),
});

/** Uses the same safe addresses as the read view and never creates an `<img>` for a node or clipboard. */
const safeImage = imageSchema.extendSchema((previous) => (ctx) => {
  const base = previous(ctx);
  return {
    ...base,
    parseDOM: [
      {
        tag: '[data-image-src]',
        priority: 60,
        getAttrs: (dom) => {
          if (!(dom instanceof HTMLElement)) return false;
          return { src: dom.dataset.imageSrc ?? '', alt: dom.dataset.imageAlt ?? '', title: dom.dataset.imageTitle ?? '' };
        },
      },
      ...(base.parseDOM ?? []),
    ],
    toDOM(node) {
      const src = attrText(node.attrs, 'src');
      const attrs = {
        'data-image-src': src,
        'data-image-alt': attrText(node.attrs, 'alt'),
        'data-image-title': attrText(node.attrs, 'title'),
      };
      const name = attrs['data-image-alt'] || src || 'Image';
      const address = toSafeAddress(src);
      if (!address || node.marks.some((mark) => mark.type.name === 'link')) return ['span', attrs, name];
      return ['a', { ...linkAttributes(address), ...attrs }, name];
    },
  };
});

const safeLink = linkSchema.extendSchema((previous) => (ctx) => ({
  ...previous(ctx),
  toDOM(mark) {
    const address = toSafeAddress(attrText(mark.attrs, 'href'));
    return address ? ['a', linkAttributes(address), 0] : ['span', 0];
  },
}));

const ALIGN: Record<string, string> = { left: 'text-left', center: 'text-center', right: 'text-right' };

const alignmentOf = (dom: HTMLElement): string => {
  for (const [alignment, className] of Object.entries(ALIGN)) if (dom.classList.contains(className)) return alignment;
  return dom.style.textAlign || 'left';
};

const cellSchema = (tag: 'td' | 'th', schema: typeof tableCellSchema | typeof tableHeaderSchema) =>
  schema.extendSchema((previous) => (ctx) => ({
    ...previous(ctx),
    parseDOM: [
      {
        tag,
        priority: 60,
        getAttrs: (dom) => (dom instanceof HTMLElement ? { alignment: alignmentOf(dom), colspan: 1, rowspan: 1, colwidth: null } : false),
      },
    ],
    toDOM(node) {
      const attrs: Record<string, string | number> = { class: ALIGN[attrText(node.attrs, 'alignment')] ?? 'text-left' };
      if (node.attrs.colspan !== 1 && typeof node.attrs.colspan === 'number') attrs.colspan = node.attrs.colspan;
      if (node.attrs.rowspan !== 1 && typeof node.attrs.rowspan === 'number') attrs.rowspan = node.attrs.rowspan;
      return [tag, attrs, 0] as const;
    },
  }));

const safeTableCell = cellSchema('td', tableCellSchema);
const safeTableHeader = cellSchema('th', tableHeaderSchema);

/** A long line scrolls sideways, so the code block takes the keyboard focus like it does in the read view. */
const safeCodeBlock = codeBlockSchema.extendSchema((previous) => (ctx) => {
  const base = previous(ctx);
  if (!base.toDOM) return base;
  const baseToDOM = base.toDOM;
  return {
    ...base,
    toDOM(node): DOMOutputSpec {
      const spec = baseToDOM(node);
      if (!Array.isArray(spec) || spec[0] !== 'pre') return spec;
      const [, attributes, ...children] = spec as readonly [string, ...unknown[]];
      const attrs = typeof attributes === 'object' && attributes !== null ? { ...(attributes as Record<string, unknown>) } : {};
      return ['pre', { ...attrs, tabIndex: 0, role: 'group', 'aria-label': 'Code' }, ...children];
    },
  };
});

const CONTENT_LOOK = [
  'min-h-48 outline-none [&_.ProseMirror]:outline-none',
  '[&_>_*+*]:mt-3 [&_p]:leading-[1.55]',
  '[&_h1]:text-[22px]/7 [&_h1]:font-medium [&_h2]:text-[17px]/[23px] [&_h2]:font-medium [&_h3]:text-sm [&_h3]:font-semibold [&_h4]:text-sm [&_h4]:font-semibold [&_h5]:text-sm [&_h5]:font-semibold [&_h6]:text-sm [&_h6]:font-semibold',
  '[&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-1 [&_ul_ul]:list-[circle]',
  "[&_li[data-item-type='task']]:relative [&_li[data-item-type='task']]:list-none [&_li[data-item-type='task']]:pl-7 [&_.milkdown-task-checkbox]:absolute [&_.milkdown-task-checkbox]:top-1.5 [&_.milkdown-task-checkbox]:left-0 [&_.milkdown-task-checkbox]:size-4 [&_.milkdown-task-checkbox]:accent-check",
  '[&_blockquote]:border-l-2 [&_blockquote]:border-quote-line [&_blockquote]:pl-3.5 [&_blockquote]:text-muted',
  '[&_pre]:overflow-x-auto [&_pre]:rounded-[14px] [&_pre]:border [&_pre]:border-line [&_pre]:bg-field [&_pre]:p-3.5 [&_pre]:outline-offset-2 [&_pre]:outline-primary [&_pre]:focus-visible:outline-2 [&_pre]:scrollbar-quiet [&_code]:font-mono [&_code]:text-code',
  '[&_a]:text-primary [&_a]:underline [&_a]:underline-offset-3',
  '[&_table]:my-2 [&_table]:w-full [&_table]:text-left [&_td]:border [&_td]:border-line [&_td]:p-2 [&_th]:border [&_th]:border-line [&_th]:p-2',
].join(' ');

const EMPTY_FORMAT: GfmFormat = {
  strong: false,
  emphasis: false,
  inlineCode: false,
  strikethrough: false,
  link: null,
  block: 'paragraph',
  headingLevel: null,
  list: null,
  blockquote: false,
};

interface Callbacks {
  onChange: (markdown: string) => void;
  onFormat: (format: GfmFormat) => void;
  isDisabled: () => boolean;
}

function createDescriptionEditor(root: HTMLElement, text: string, callbacks: Callbacks): Editor {
  let initialDoc: ProseNode | undefined;
  return Editor.make()
    .use(commonmark).use(gfm).use(taskCheckboxPlugin).use(history).use(clipboard).use(listener)
    .use([...safeCodeBlock, ...safeImage, ...safeLink, ...safeTableCell, ...safeTableHeader])
    .config((ctx) => {
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, text);
      ctx.set(listenerConfigCtx, { debounce: 0 });
      ctx.update(editorViewOptionsCtx, (previous) => ({
        ...previous,
        attributes: { ...(typeof previous.attributes === 'object' ? previous.attributes : {}), 'aria-label': 'Description', 'aria-multiline': 'true' },
        editable: () => !callbacks.isDisabled(),
      }));
      const events = ctx.get(listenerCtx);
      events.markdownUpdated((current, markdown) => {
        initialDoc ??= current.get(parserCtx)(text);
        callbacks.onChange(current.get(editorStateCtx).doc.eq(initialDoc) ? text : markdown);
      });
      events.stateUpdated((current, state) => {
        callbacks.onFormat(getGfmFormat(current, state));
      });
    });
}

function updateEditor(editor: Editor, isDisabled: boolean, isInvalid: boolean, describedBy: string | undefined) {
  if (editor.status !== EditorStatus.Created) return;
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    view.setProps({ editable: () => !isDisabled });
    view.dom.setAttribute('aria-invalid', String(isInvalid));
    if (describedBy) view.dom.setAttribute('aria-describedby', describedBy);
    else view.dom.removeAttribute('aria-describedby');
  });
}

interface MilkdownDescriptionProps {
  text: string;
  isDisabled: boolean;
  isInvalid: boolean;
  describedBy?: string | undefined;
  onChange: (markdown: string) => void;
  onUnavailable: () => void;
}

/** The Milkdown editor alone. `DescriptionEditor` loads it together with the safety check. */
export function MilkdownDescription({ text, isDisabled, isInvalid, describedBy, onChange, onUnavailable }: MilkdownDescriptionProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Editor | undefined>(undefined);
  const isDisabledRef = useRef(isDisabled);
  const isInvalidRef = useRef(isInvalid);
  const describedByRef = useRef(describedBy);
  const [format, setFormat] = useState<GfmFormat>(EMPTY_FORMAT);
  const notifyChange = useEffectEvent(onChange);
  const notifyUnavailable = useEffectEvent(onUnavailable);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let active = true;
    const editor = createDescriptionEditor(root, text, {
      onChange: (markdown) => { if (active) notifyChange(markdown); },
      onFormat: (next) => { if (active) setFormat(next); },
      isDisabled: () => isDisabledRef.current,
    });
    editorRef.current = editor;
    editor.create().then(
      () => {
        if (!active) return void editor.destroy();
        updateEditor(editor, isDisabledRef.current, isInvalidRef.current, describedByRef.current);
        setFormat(editor.action((ctx) => getGfmFormat(ctx)));
        editor.ctx.get(editorViewCtx).focus();
      },
      () => { if (active) notifyUnavailable(); },
    );
    return () => {
      active = false;
      editorRef.current = undefined;
      void editor.destroy();
    };
  }, [text]);

  // Refs let the editor config read the latest props without recreating it.
  useEffect(() => {
    isDisabledRef.current = isDisabled;
    isInvalidRef.current = isInvalid;
    describedByRef.current = describedBy;
    const editor = editorRef.current;
    if (editor) updateEditor(editor, isDisabled, isInvalid, describedBy);
  }, [isDisabled, isInvalid, describedBy]);

  const focusEditor = () => {
    editorRef.current?.action((ctx) => {
      ctx.get(editorViewCtx).focus();
    });
  };
  const run = (action: (ctx: Ctx) => void) => {
    const editor = editorRef.current;
    if (!editor || isDisabledRef.current) return;
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      // A select-all selection spans the document itself, which list conversions can't wrap or convert.
      if (view.state.selection instanceof AllSelection) {
        const start = Selection.findFrom(view.state.doc.resolve(0), 1, true);
        const end = Selection.findFrom(view.state.doc.resolve(view.state.doc.content.size), -1, true);
        if (start && end && start.from <= end.to) {
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start.from, end.to)));
        }
      }
      action(ctx);
      ctx.get(editorViewCtx).focus();
    });
  };
  const setHeading = (level: 1 | 2 | 3 | null) => {
    run((ctx) => {
      if (level === null) callCommand(turnIntoTextCommand.key)(ctx);
      else callCommand(wrapInHeadingCommand.key, level)(ctx);
    });
  };
  const runCommand = (command: FormatCommand) => {
    run((ctx) => {
      switch (command) {
        case 'strong':
          callCommand(toggleStrongCommand.key)(ctx);
          break;
        case 'emphasis':
          callCommand(toggleEmphasisCommand.key)(ctx);
          break;
        case 'strikethrough':
          callCommand(toggleStrikethroughCommand.key)(ctx);
          break;
        case 'inlineCode':
          callCommand(toggleInlineCodeCommand.key)(ctx);
          break;
        case 'bulletList':
          callCommand(toggleBulletListCommand.key)(ctx);
          break;
        case 'orderedList':
          callCommand(toggleOrderedListCommand.key)(ctx);
          break;
        case 'taskList':
          callCommand(toggleTaskListCommand.key)(ctx);
          break;
        case 'blockquote':
          callCommand(toggleBlockquoteCommand.key)(ctx);
          break;
        case 'codeBlock':
          if (getGfmFormat(ctx).block === 'code_block') callCommand(turnIntoTextCommand.key)(ctx);
          else callCommand(createCodeBlockCommand.key)(ctx);
          break;
      }
    });
  };
  const setLink = (address: string) => {
    run((ctx) => {
      if (getGfmFormat(ctx).link) callCommand(updateLinkCommand.key, { href: address })(ctx);
      else callCommand(setLinkCommand.key, { href: address })(ctx);
    });
  };
  const removeLink = () => {
    run((ctx) => { callCommand(removeLinkCommand.key)(ctx); });
  };

  return (
    <div className="grid min-w-0 grid-cols-1">
      <div className="min-w-0 border-b border-line">
        <FormattingBar
          format={format}
          isDisabled={isDisabled}
          onFocusEditor={focusEditor}
          onHeading={setHeading}
          onCommand={runCommand}
          onSetLink={setLink}
          onRemoveLink={removeLink}
        />
      </div>
      <div ref={rootRef} className={`${CONTENT_LOOK} min-w-0 px-4 pt-4`} />
    </div>
  );
}

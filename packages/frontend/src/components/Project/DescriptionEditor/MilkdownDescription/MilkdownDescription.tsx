import {
  defaultValueCtx, Editor, EditorStatus, editorStateCtx,
  editorViewCtx, editorViewOptionsCtx, parserCtx, rootCtx,
} from '@milkdown/kit/core';
import { clipboard } from '@milkdown/kit/plugin/clipboard';
import { history } from '@milkdown/kit/plugin/history';
import { listener, listenerConfigCtx, listenerCtx } from '@milkdown/kit/plugin/listener';
import { commonmark, imageSchema, linkSchema } from '@milkdown/kit/preset/commonmark';
import { gfm, tableCellSchema, tableHeaderSchema, taskCheckboxPlugin } from '@milkdown/kit/preset/gfm';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { useEffect, useEffectEvent, useRef } from 'react';
import { toSafeAddress } from '../../../../utils/safe-address.ts';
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
const safeImage = imageSchema.extendSchema((previous) => (ctx) => ({
  ...previous(ctx),
  toDOM(node) {
    const src = attrText(node.attrs, 'src');
    const name = attrText(node.attrs, 'alt') || src || 'Image';
    const address = toSafeAddress(src);
    if (!address || node.marks.some((mark) => mark.type.name === 'link')) return ['span', name];
    return ['a', linkAttributes(address), name];
  },
}));

const safeLink = linkSchema.extendSchema((previous) => (ctx) => ({
  ...previous(ctx),
  toDOM(mark) {
    const address = toSafeAddress(attrText(mark.attrs, 'href'));
    return address ? ['a', linkAttributes(address), 0] : ['span', 0];
  },
}));

function cellToDOM(tag: 'td' | 'th') {
  return (node: ProseNode) => {
    const alignment = attrText(node.attrs, 'alignment');
    const attrs: Record<string, string | number> = {
      class: alignment === 'center' ? 'text-center' : alignment === 'right' ? 'text-right' : 'text-left',
    };
    if (node.attrs.colspan !== 1 && typeof node.attrs.colspan === 'number') attrs.colspan = node.attrs.colspan;
    if (node.attrs.rowspan !== 1 && typeof node.attrs.rowspan === 'number') attrs.rowspan = node.attrs.rowspan;
    return [tag, attrs, 0] as const;
  };
}

const safeTableCell = tableCellSchema.extendSchema((previous) => (ctx) => ({ ...previous(ctx), toDOM: cellToDOM('td') }));
const safeTableHeader = tableHeaderSchema.extendSchema((previous) => (ctx) => ({ ...previous(ctx), toDOM: cellToDOM('th') }));

interface Callbacks {
  onChange: (markdown: string) => void;
  isDisabled: () => boolean;
}

function createDescriptionEditor(root: HTMLElement, text: string, callbacks: Callbacks): Editor {
  let initialDoc: ProseNode | undefined;
  return Editor.make()
    .use(commonmark)
    .use(gfm)
    .use(taskCheckboxPlugin)
    .use(history)
    .use(clipboard)
    .use(listener)
    .use([...safeImage, ...safeLink, ...safeTableCell, ...safeTableHeader])
    .config((ctx) => {
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, text);
      ctx.set(listenerConfigCtx, { debounce: 0 });
      ctx.update(editorViewOptionsCtx, (previous) => ({
        ...previous,
        attributes: {
          ...(typeof previous.attributes === 'object' ? previous.attributes : {}),
          'aria-label': 'Description',
          'aria-multiline': 'true',
        },
        editable: () => !callbacks.isDisabled(),
      }));
      ctx.get(listenerCtx).markdownUpdated((current, markdown) => {
        initialDoc ??= current.get(parserCtx)(text);
        callbacks.onChange(current.get(editorStateCtx).doc.eq(initialDoc) ? text : markdown);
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
  const notifyChange = useEffectEvent(onChange);
  const notifyUnavailable = useEffectEvent(onUnavailable);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let active = true;
    const editor = createDescriptionEditor(root, text, {
      onChange: (markdown) => {
        if (active) notifyChange(markdown);
      },
      isDisabled: () => isDisabledRef.current,
    });
    editorRef.current = editor;
    editor.create().then(
      () => {
        if (!active) return void editor.destroy();
        updateEditor(editor, isDisabledRef.current, isInvalidRef.current, describedByRef.current);
        editor.ctx.get(editorViewCtx).focus();
      },
      () => {
        if (active) notifyUnavailable();
      },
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

  return <div ref={rootRef} />;
}

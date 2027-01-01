import { defaultValueCtx, Editor, EditorStatus, editorViewCtx, editorViewOptionsCtx, rootCtx } from '@milkdown/kit/core';
import { clipboard } from '@milkdown/kit/plugin/clipboard';
import { history } from '@milkdown/kit/plugin/history';
import { listener, listenerConfigCtx, listenerCtx } from '@milkdown/kit/plugin/listener';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import type { MarkViewConstructor, NodeViewConstructor } from '@milkdown/kit/prose/view';
import { useEffect, useEffectEvent, useRef } from 'react';
import { toSafeAddress } from '../../../utils/safe-address.ts';
import { canEditInMilkdown } from './MarkdownSafety.ts';

export { canEditInMilkdown };

interface Callbacks {
  onChange: (markdown: string) => void;
  isDisabled: () => boolean;
}

const attrText = (attrs: Record<string, unknown>, name: string): string => {
  const value = attrs[name];
  return typeof value === 'string' ? value : '';
};

/** Never creates an `<img>`: an image from another website becomes a safe link, or its name. */
const imageView: NodeViewConstructor = (node) => {
  const attrs = node.attrs as Record<string, unknown>;
  const source = attrText(attrs, 'src');
  const name = attrText(attrs, 'alt') || source || 'Image';
  const address = toSafeAddress(source);
  if (!address) {
    const span = document.createElement('span');
    span.textContent = name;
    return { dom: span };
  }
  const link = document.createElement('a');
  link.href = address;
  link.textContent = name;
  link.contentEditable = 'false';
  if (!address.startsWith('mailto:')) {
    link.target = '_blank';
    link.rel = 'noreferrer';
  }
  return { dom: link };
};

/** Uses the same safe addresses as the read view, so nothing in an editor can run a script. */
const linkView: MarkViewConstructor = (mark) => {
  const address = toSafeAddress(attrText(mark.attrs, 'href'));
  const dom = document.createElement(address ? 'a' : 'span');
  if (address) {
    (dom as HTMLAnchorElement).href = address;
    if (!address.startsWith('mailto:')) {
      (dom as HTMLAnchorElement).target = '_blank';
      (dom as HTMLAnchorElement).rel = 'noreferrer';
    }
  }
  return { dom };
};

export function createDescriptionEditor(root: HTMLElement, text: string, callbacks: Callbacks): Editor {
  return Editor.make()
    .use(commonmark)
    .use(gfm)
    .use(history)
    .use(clipboard)
    .use(listener)
    .config((ctx) => {
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, text);
      ctx.set(listenerConfigCtx, { debounce: 0 });
      ctx.update(editorViewOptionsCtx, (previous) => {
        const attributes = typeof previous.attributes === 'object' ? previous.attributes : {};
        return {
          ...previous,
          attributes: { ...attributes, 'aria-label': 'Description', 'aria-multiline': 'true' },
          editable: () => !callbacks.isDisabled(),
          nodeViews: { image: imageView },
          markViews: { link: linkView },
        };
      });
      ctx.get(listenerCtx).markdownUpdated((_ctx, markdown) => {
        callbacks.onChange(markdown);
      });
    });
}

interface MilkdownDescriptionProps {
  text: string;
  isDisabled: boolean;
  onChange: (markdown: string) => void;
  onUnavailable: () => void;
}

/** The Milkdown editor alone. `DescriptionEditor` loads it together with the safety check. */
export function MilkdownDescription({ text, isDisabled, onChange, onUnavailable }: MilkdownDescriptionProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Editor | undefined>(undefined);
  const isDisabledRef = useRef(isDisabled);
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
        if (!active) {
          void editor.destroy();
          return;
        }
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

  useEffect(() => {
    isDisabledRef.current = isDisabled;
    const editor = editorRef.current;
    if (!editor || editor.status !== EditorStatus.Created) return;
    editor.action((ctx) => {
      ctx.get(editorViewCtx).setProps({ editable: () => !isDisabledRef.current });
    });
  }, [isDisabled]);

  return <div ref={rootRef} />;
}

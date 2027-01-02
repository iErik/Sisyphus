import { Editor, parserCtx, remarkCtx, serializerCtx } from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import type { MarkdownNode } from '@milkdown/kit/transformer';

let checker: Promise<Editor> | undefined;

function getChecker(): Promise<Editor> {
  checker ??= Editor.make()
    .enableView(false)
    .use(commonmark)
    .use(gfm)
    .create()
    .catch((reason: unknown) => {
      checker = undefined;
      throw reason instanceof Error ? reason : new Error('The Markdown checker could not start.');
    });
  return checker;
}

/**
 * Whether Milkdown can open this Markdown and save it unchanged without changing its meaning.
 * Reference links that become normal links count as the same. Unused definitions, empty list items
 * and GitHub alerts count as damage, even though Milkdown parses them to the same document.
 */
export async function canEditInMilkdown(markdown: string): Promise<boolean> {
  const editor = await getChecker();
  return editor.action((ctx) => {
    try {
      const ast = ctx.get(remarkCtx).parse(markdown) as unknown as MarkdownNode;
      if (hasExplicitDamage(ast)) return false;
      const parser = ctx.get(parserCtx);
      const doc = parser(markdown);
      const saved = ctx.get(serializerCtx)(doc);
      return parser(saved).eq(doc);
    } catch {
      return false;
    }
  });
}

const ALERT = /^\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\r?\n|$)/i;

function hasExplicitDamage(root: MarkdownNode): boolean {
  const references = new Set<string>();
  visit(root, (node) => {
    if (node.type !== 'linkReference' && node.type !== 'imageReference') return;
    const id = identifierOf(node);
    if (id) references.add(id);
  });

  const definitions = new Set<string>();
  let damaged = false;
  visit(root, (node) => {
    if (node.type === 'definition') {
      const id = identifierOf(node);
      if (!id || !references.has(id) || definitions.has(id)) damaged = true;
      else definitions.add(id);
    } else if (node.type === 'listItem' && isEmptyListItem(node)) {
      damaged = true;
    } else if (node.type === 'blockquote' && startsWithAlert(node)) {
      damaged = true;
    }
  });
  return damaged;
}

function visit(node: MarkdownNode, check: (node: MarkdownNode) => void): void {
  check(node);
  for (const child of node.children ?? []) visit(child, check);
}

const identifierOf = (node: MarkdownNode): string | undefined =>
  typeof node.identifier === 'string' ? node.identifier.toLowerCase() : undefined;

function isEmptyListItem(node: MarkdownNode): boolean {
  const children = node.children ?? [];
  return (
    children.length === 0 ||
    children.every((child) => child.type === 'paragraph' && (child.children?.length ?? 0) === 0)
  );
}

function startsWithAlert(node: MarkdownNode): boolean {
  const first = node.children?.[0];
  const firstInline = first?.type === 'paragraph' ? first.children?.[0] : undefined;
  return firstInline?.type === 'text' && typeof firstInline.value === 'string' && ALERT.test(firstInline.value);
}

import { createContext, use, useMemo, type CSSProperties, type ReactNode } from 'react';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { splitIssueIds, useProjectPrefixes } from '../../../../utils/issue-links.ts';
import { Icon } from '../../../Icon/Icon.tsx';
import { IssueLink } from '../../IssueLink/IssueLink.tsx';

type HastElement = NonNullable<ExtraProps['node']>;

/** Markdown with GitHub's additions. No text ever becomes HTML: tags show as they were written. */
export function FormattedMarkdown({ text }: { text: string }) {
  const prefixes = useProjectPrefixes();
  const plugins = useMemo(() => [prepareHeadings, () => linkIssueIds(prefixes)], [prefixes]);
  return (
    <div className="grid grid-cols-1 gap-3.5">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={plugins} urlTransform={toSafeAddress} components={COMPONENTS}>
        {text}
      </ReactMarkdown>
    </div>
  );
}

/** Whether something is part of a link already, because a link can't have another one inside. */
const IsInLink = createContext(false);

const LIST = 'grid grid-cols-1 gap-1.5 pl-6.5 marker:text-muted';
const SCROLLS_SIDEWAYS =
  'overflow-x-auto rounded-[14px] border border-line outline-offset-2 outline-primary scrollbar-quiet focus-visible:outline-2';

const COMPONENTS: Components = {
  h1: (props) => <Heading {...props} look="text-[22px]/7 font-medium" />,
  h2: (props) => <Heading {...props} look="text-[17px]/[23px] font-medium" />,
  h3: SmallHeading,
  h4: SmallHeading,
  h5: SmallHeading,
  h6: SmallHeading,
  strong: ({ children }) => <strong className="font-bold">{children}</strong>,
  a: ({ node, href, children, ...rest }) => {
    // The way back from a footnote, which would need an address of its own on the page.
    if ('data-footnote-backref' in rest) return null;
    const issueId = node?.properties['dataIssueId'];
    if (typeof issueId === 'string') return <IssueLink id={issueId} />;
    return href ? <Link address={href}>{children}</Link> : children;
  },
  img: LinkToImage,
  ul: ({ children }) => <ul className={`${LIST} list-disc in-[ul]:list-[circle]`}>{children}</ul>,
  ol: ({ children, start }) => <ol start={start} className={`${LIST} list-decimal`}>{children}</ol>,
  li: ListItem,
  // The list item shows whether it's done.
  input: () => null,
  blockquote: ({ children }) => (
    <blockquote className="grid grid-cols-1 gap-2 border-l-2 border-quote-line py-0.5 pl-3.5 text-muted">{children}</blockquote>
  ),
  hr: () => <hr className="border-line" />,
  pre: ({ children }) => (
    <pre tabIndex={0} role="group" aria-label="Code" className={`${SCROLLS_SIDEWAYS} bg-field px-4 py-3.5 leading-5`}>
      {children}
    </pre>
  ),
  code: ({ children }) => (
    <code className="font-mono text-[13px] font-normal text-primary in-[pre]:text-[12.5px] in-[pre]:text-code">{children}</code>
  ),
  table: ({ children }) => (
    <div tabIndex={0} role="group" aria-label="Table" className={SCROLLS_SIDEWAYS}>
      <table className="w-full text-left text-xs/[19px] font-normal">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-field text-primary">{children}</thead>,
  tr: ({ children }) => <tr className="border-line not-first:border-t in-[tbody]:border-t">{children}</tr>,
  th: ({ children, style }) => <th className={`${CELL} ${alignmentOf(style)} font-semibold`}>{children}</th>,
  td: ({ children, style }) => <td className={`${CELL} ${alignmentOf(style)}`}>{children}</td>,
};

// Long words break only once a column is this narrow, and the table scrolls instead of getting narrower.
const CELL = 'min-w-24 px-3.5 py-2.5 align-top';

const alignmentOf = (style: CSSProperties | undefined) =>
  ({ center: 'text-center', right: 'text-right' })[String(style?.textAlign)] ?? 'text-left';

interface HeadingProps {
  look: string;
  id?: string | undefined;
  children?: ReactNode;
  /** Both from `prepareHeadings`. */
  'data-depth'?: number;
  'data-progress'?: string;
}

const LEVELS = ['h3', 'h4', 'h5', 'h6'] as const;

function SmallHeading(props: Omit<HeadingProps, 'look'>) {
  return <Heading {...props} look="text-xs/[19px] font-semibold" />;
}

function Heading({ look, id, children, 'data-depth': depth = 0, 'data-progress': progress }: HeadingProps) {
  // Only for screen readers, which read it out at every link to a footnote.
  if (id === FOOTNOTES_ID) return <h3 id={id} className="sr-only">{children}</h3>;
  const Level = LEVELS[depth] ?? 'h6';
  return (
    <Level className={`${look} text-primary`}>
      {children}
      {progress && <span className="ml-2.5 text-xs font-normal text-muted"> {progress}</span>}
    </Level>
  );
}

function ListItem({ node, className, children }: ExtraProps & { className?: string; children?: ReactNode }) {
  const inside = '[&>:is(ul,ol,pre,div,blockquote,p+p)]:mt-1.5';
  if (!node || !className?.includes('task-list-item')) return <li className={inside}>{children}</li>;
  const isDone = isTicked(findAll(node, isCheckbox)[0]);
  return (
    <li className={`relative list-none text-xs font-normal ${inside} ${isDone ? 'text-muted' : 'text-primary'}`}>
      <span
        role="img"
        aria-label={isDone ? 'Done' : 'Not done'}
        className={`absolute top-px -left-6.5 grid size-4 place-content-center rounded-full *:size-2.75 ${isDone ? 'bg-check text-on-check' : 'border border-disabled'}`}
      >
        {isDone && <Icon name="check" />}
      </span>
      {children}
    </li>
  );
}

function Link({ address, children }: { address: string; children: ReactNode }) {
  const newTab = address.startsWith('mailto:') ? {} : { target: '_blank', rel: 'noreferrer' };
  return (
    <a
      {...newTab}
      href={address}
      className="rounded-sm text-primary underline underline-offset-3 outline-offset-2 outline-primary focus-visible:outline-2"
    >
      <IsInLink value>{children}</IsInLink>
    </a>
  );
}

/** Loading an image would tell the other website who reads the text. */
function LinkToImage({ src, alt }: { src?: unknown; alt?: string | undefined }) {
  const address = typeof src === 'string' ? src : '';
  const name = alt || address || 'Image';
  return use(IsInLink) || !address ? name : <Link address={address}>{name}</Link>;
}

/** Gives nothing for whatever isn't a website or an email address, such as `javascript:` or a page of Sisyphus. */
function toSafeAddress(address: string): string {
  if (!URL.canParse(address)) return '';
  const { protocol, href } = new URL(address);
  return ['http:', 'https:', 'mailto:'].includes(protocol) ? href : '';
}

const FOOTNOTES_ID = 'footnote-label';

/**
 * Makes the largest headings of a text level 3, right below the issue's title, whatever they started with.
 * Also says next to a heading how much of the checklist directly below it is done.
 */
function prepareHeadings() {
  return (text: Pick<HastElement, 'children'>) => {
    const headings = findAll(text, isHeading).filter(({ properties }) => properties['id'] !== FOOTNOTES_ID);
    const largest = Math.min(...headings.map(levelOf));
    for (const heading of headings) heading.properties['dataDepth'] = levelOf(heading) - largest;

    const blocks = text.children.filter((child) => child.type !== 'text' || child.value.trim() !== '');
    for (const [index, heading] of blocks.entries()) {
      const list = blocks[index + 1];
      if (heading.type !== 'element' || !isHeading(heading)) continue;
      if (list?.type !== 'element' || !['ul', 'ol'].includes(list.tagName)) continue;
      const boxes = findAll(list, isCheckbox);
      if (boxes.length === 0) continue;
      heading.properties['dataProgress'] = `${boxes.filter(isTicked).length.toString()} of ${boxes.length.toString()}`;
    }
  };
}

const SKIP_IN_LINKS = new Set(['a', 'code', 'pre']);

/** Turns IDs of existing projects into links, leaving code and existing links untouched. */
function linkIssueIds(prefixes: ReadonlySet<string>) {
  return (root: Pick<HastElement, 'children'>) => {
    if (prefixes.size === 0) return;
    replaceIssueIds(root, prefixes);
  };
}

function replaceIssueIds(parent: Pick<HastElement, 'children'>, prefixes: ReadonlySet<string>): void {
  const next: HastElement['children'] = [];
  for (const child of parent.children) {
    if (child.type === 'element') {
      if (!SKIP_IN_LINKS.has(child.tagName)) replaceIssueIds(child, prefixes);
      next.push(child);
    } else if (child.type === 'text') {
      for (const part of splitIssueIds(child.value, prefixes)) {
        next.push(
          part.kind === 'text'
            ? { type: 'text', value: part.text }
            : { type: 'element', tagName: 'a', properties: { dataIssueId: part.id }, children: [] },
        );
      }
    } else {
      next.push(child);
    }
  }
  parent.children = next;
}

/** Every element like this inside another one, in the order of the text. */
const findAll = (parent: Pick<HastElement, 'children'>, isWanted: (element: HastElement) => boolean): HastElement[] =>
  parent.children.flatMap((child) => {
    if (child.type !== 'element') return [];
    return isWanted(child) ? [child] : findAll(child, isWanted);
  });

const isHeading = ({ tagName }: HastElement) => /^h[1-6]$/.test(tagName);
const levelOf = ({ tagName }: HastElement) => Number(tagName.slice(1));
const isCheckbox = ({ tagName }: HastElement) => tagName === 'input';
const isTicked = (box: HastElement | undefined) => box?.properties['checked'] === true;

import { createContext, use, type ReactNode } from 'react';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Icon } from '../../../Icon/Icon.tsx';

type Element = NonNullable<ExtraProps['node']>;

/** Markdown with GitHub's additions. No text ever becomes HTML: tags show as they were written. */
export const FormattedMarkdown = ({ text }: { text: string }) => (
  <div className="grid grid-cols-1 gap-3.5">
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[countChecklists]} urlTransform={toSafeAddress} components={COMPONENTS}>
      {text}
    </ReactMarkdown>
  </div>
);

/** Whether something is part of a link already, because a link can't have another one inside. */
const IsInLink = createContext(false);

const LIST = 'grid grid-cols-1 gap-1.5 pl-6.5 marker:text-muted';
const SMALL_HEADING = 'text-xs/[19px] font-semibold';
const SCROLLS_SIDEWAYS =
  'overflow-x-auto rounded-[14px] border border-line outline-offset-2 outline-primary scrollbar-quiet focus-visible:outline-2';

const COMPONENTS: Components = {
  // The issue's title is a heading of level 2, so the ones in its description start below that.
  h1: (props) => <Heading {...props} level="h3" look="text-[22px]/7 font-medium" />,
  h2: (props) => <Heading {...props} level="h4" look="text-[17px]/[23px] font-medium" />,
  h3: (props) => <Heading {...props} level="h5" look={SMALL_HEADING} />,
  h4: (props) => <Heading {...props} level="h6" look={SMALL_HEADING} />,
  h5: (props) => <Heading {...props} level="h6" look={SMALL_HEADING} />,
  h6: (props) => <Heading {...props} level="h6" look={SMALL_HEADING} />,
  strong: ({ children }) => <strong className="font-bold">{children}</strong>,
  a: ({ href, children, ...rest }) => {
    // The way back from a footnote, which would need an address of its own on the page.
    if ('data-footnote-backref' in rest) return null;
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
    <code className="font-mono text-[13px] font-normal text-primary in-[pre]:text-[12.5px] in-[pre]:text-notice">{children}</code>
  ),
  table: ({ children }) => (
    <div tabIndex={0} role="group" aria-label="Table" className={SCROLLS_SIDEWAYS}>
      <table className="w-full text-left text-xs/[19px] font-normal">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-field text-primary">{children}</thead>,
  tr: ({ children }) => <tr className="border-line not-first:border-t in-[tbody]:border-t">{children}</tr>,
  th: ({ children, style }) => <th style={style} className={`${CELL} font-semibold`}>{children}</th>,
  td: ({ children, style }) => <td style={style} className={CELL}>{children}</td>,
};

// Long words break only once a column is this narrow, and the table scrolls instead of getting narrower.
const CELL = 'min-w-24 px-3.5 py-2.5 align-top';

interface HeadingProps {
  level: 'h3' | 'h4' | 'h5' | 'h6';
  look: string;
  children?: ReactNode;
  /** From `countChecklists`. */
  'data-progress'?: string;
}

function Heading({ level: Level, look, children, 'data-progress': progress }: HeadingProps) {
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
  const isDone = isTicked(findCheckboxes(node)[0]);
  return (
    <li className={`relative list-none text-xs font-normal ${inside} ${isDone ? 'text-muted' : 'text-primary'}`}>
      <span
        role="img"
        aria-label={isDone ? 'Done' : 'Not done'}
        className={`absolute top-px -left-6.5 grid size-4 place-content-center rounded-full *:size-2.75 ${isDone ? 'bg-status-green text-on-action' : 'border border-disabled'}`}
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

/** Says next to a heading how much of the checklist directly below it is done. */
function countChecklists() {
  return ({ children }: Pick<Element, 'children'>) => {
    const blocks = children.filter((child) => child.type !== 'text' || child.value.trim() !== '');
    for (const [index, heading] of blocks.entries()) {
      const list = blocks[index + 1];
      if (heading.type !== 'element' || !/^h[1-6]$/.test(heading.tagName)) continue;
      if (list?.type !== 'element' || !['ul', 'ol'].includes(list.tagName)) continue;
      const boxes = findCheckboxes(list);
      if (boxes.length === 0) continue;
      heading.properties['dataProgress'] = `${boxes.filter(isTicked).length.toString()} of ${boxes.length.toString()}`;
    }
  };
}

const findCheckboxes = (element: Element): Element[] =>
  element.children.flatMap((child) => {
    if (child.type !== 'element') return [];
    return child.tagName === 'input' ? [child] : findCheckboxes(child);
  });

const isTicked = (box: Element | undefined) => box?.properties['checked'] === true;

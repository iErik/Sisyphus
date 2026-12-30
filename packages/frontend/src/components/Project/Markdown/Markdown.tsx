import { Component, lazy, Suspense, type ReactNode } from 'react';

// Only downloaded once there's a text to show, because it's large.
const FormattedMarkdown = lazy(async () => {
  const { FormattedMarkdown } = await import('./FormattedMarkdown/FormattedMarkdown.tsx');
  return { default: FormattedMarkdown };
});

interface MarkdownProps {
  text: string;
  /** What to show while the code for it loads. */
  placeholder: ReactNode;
}

/** A text that people wrote in Markdown. The only place that knows which library reads it. */
export const Markdown = ({ text, placeholder }: MarkdownProps) => (
  <div className="text-[14.5px]/[1.55] font-medium wrap-anywhere text-description">
    {/* Another text gets a new try. */}
    <PlainTextOnError key={text} text={text}>
      <Suspense fallback={placeholder}>
        <FormattedMarkdown text={text} />
      </Suspense>
    </PlainTextOnError>
  </div>
);

/** Shows the text as it was written if its code can't be loaded, or if it's too deeply nested to read. */
class PlainTextOnError extends Component<{ text: string; children: ReactNode }, { hasFailed: boolean }> {
  override state = { hasFailed: false };

  static getDerivedStateFromError() {
    return { hasFailed: true };
  }

  override render() {
    if (!this.state.hasFailed) return this.props.children;
    return <p className="whitespace-pre-wrap">{this.props.text}</p>;
  }
}

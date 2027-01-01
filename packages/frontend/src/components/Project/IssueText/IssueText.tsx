import { Fragment } from 'react';
import { splitIssueIds, useProjectPrefixes } from '../../../utils/issue-links.ts';
import { IssueLink } from '../IssueLink/IssueLink.tsx';

interface IssueTextProps {
  text: string;
}

/** Plain text with IDs of existing projects turned into links. */
export function IssueText({ text }: IssueTextProps) {
  const prefixes = useProjectPrefixes();
  return splitIssueIds(text, prefixes).map((part, index) =>
    part.kind === 'issue' ? <IssueLink key={index} id={part.id} /> : <Fragment key={index}>{part.text}</Fragment>,
  );
}

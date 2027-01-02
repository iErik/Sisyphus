/** Gives nothing for whatever isn't a website or an email address, such as `javascript:` or a page of Sisyphus. */
export function toSafeAddress(address: string): string {
  if (!URL.canParse(address)) return '';
  const { protocol, href } = new URL(address);
  return ['http:', 'https:', 'mailto:'].includes(protocol) ? href : '';
}

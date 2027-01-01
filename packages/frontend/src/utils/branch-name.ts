/** The branch name for an issue: its lowercase ID and title, at most 60 characters, cut at a whole word. */
export function issueBranchName(id: string, title: string): string {
  const prefix = id.toLowerCase();
  const words = title.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').split('-').filter(Boolean);
  if (words.length === 0) return prefix;
  const room = 60 - prefix.length - 1;
  if (room <= 0) return prefix;
  let slug = '';
  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word;
    if (next.length > room) {
      // A single word too long for the whole branch is cut to fit; otherwise the word is left out.
      if (!slug) slug = word.slice(0, room);
      break;
    }
    slug = next;
  }
  return slug ? `${prefix}-${slug}` : prefix;
}

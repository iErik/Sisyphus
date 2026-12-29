const COLORS = ['bg-avatar-purple', 'bg-avatar-blue', 'bg-avatar-orange', 'bg-avatar-green'];

// The one of 36 pixels has smaller letters than the one of 30, as in the design.
const SIZES = {
  20: 'size-5 text-[9.5px]',
  22: 'size-5.5 text-[9.5px]',
  30: 'size-7.5 text-[14.25px]',
  36: 'size-9 text-[9.5px]',
};

interface AvatarProps {
  account: { name: string; email: string };
  /** In pixels. */
  size: keyof typeof SIZES;
}

/**
 * The initials of someone, in a color that comes from their email. Screen readers skip them, so their
 * name has to be next to them.
 */
export function Avatar({ account: { name, email }, size }: AvatarProps) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-content-center overflow-hidden rounded-full whitespace-nowrap font-bold text-on-avatar ${SIZES[size]} ${findColor(email)}`}
    >
      {findInitials(name)}
    </span>
  );
}

/** Always the same color for the same email, whatever its capitals. */
function findColor(email: string): string {
  let sum = 0;
  for (const letter of email.toLowerCase()) sum += letter.codePointAt(0) ?? 0;
  return COLORS[sum % COLORS.length] ?? '';
}

const characters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** The first letter of the name, and of its last word if there are more. */
export function findInitials(name: string): string {
  const words = name.split(/\s+/);
  const initialWords = words.length > 1 ? [words[0], words.at(-1)] : words;
  // Unlike `[...word]`, this keeps a letter together with its accent, and an emoji whole.
  const initials = initialWords.map((word = '') => characters.segment(word).containing(0)?.segment);
  return initials.join('').toUpperCase();
}

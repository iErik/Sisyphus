const message = 'Use a named color from styles.css, such as text-muted, not a color value.';

// #fff, rgb(…) and other color functions, anywhere in a string.
const VALUE = String.raw`#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})(?![\da-z-])|(?<![a-z-])(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(`;

// Tailwind's bg-[red] and [color:red]. Sizes and variables, such as text-[13px], are fine.
const UTILITIES =
  'bg|text|border(-[xytrblse])?|outline|ring|ring-offset|inset-ring|shadow|inset-shadow|drop-shadow|text-shadow|fill|stroke|accent|caret|decoration|divide|placeholder|from|via|to';
const ARBITRARY = String.raw`\b(${UTILITIES})-\[(color:)?(?!var|--|length:|calc|url|image:)[a-z]|\[[a-z-]*(color|background|fill|stroke):(?!var)`;

// Any fixed color in a style or an SVG attribute, such as color: 'red' or fill="red".
const NAMES = '/^(color|fill|stroke|background|.*Color)$/';
const FIXED = String.raw`/^(?!var\(|none$|transparent$|inherit$|currentColor$)./`;

/** Options for `no-restricted-syntax` that reject color values outside the theme. */
export const rawColors = [
  `Literal[value=/${VALUE}|${ARBITRARY}/i]`,
  `TemplateElement[value.raw=/${VALUE}|${ARBITRARY}/i]`,
  `Property[key.name=${NAMES}] > Literal[value=${FIXED}]`,
  `JSXAttribute[name.name=${NAMES}] > Literal[value=${FIXED}]`,
].map((selector) => ({ selector, message }));

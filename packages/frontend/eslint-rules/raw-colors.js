const message = 'Use a named color from styles.css, such as text-muted, not a color value.';

// The address in url(…) isn't a color, whatever it contains.
const OUTSIDE_URL = String.raw`(?<!url\([^)]*)`;

// Every color name in CSS, on its own rather than inside a longer word or a variable.
const NAMES =
  'aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|black|blanchedalmond|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|(dark|light)?(blue|cyan|goldenrod|gr[ae]y|green|salmon|seagreen|slategr[ae]y)|dark(khaki|magenta|olivegreen|orange|orchid|red|slateblue|turquoise|violet)|deeppink|deepskyblue|dimgr[ae]y|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|gold|greenyellow|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lavenderblush|lawngreen|lemonchiffon|light(coral|goldenrodyellow|pink|skyblue|steelblue|yellow)|lime|limegreen|linen|magenta|maroon|medium(aquamarine|blue|orchid|purple|seagreen|slateblue|springgreen|turquoise|violetred)|midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive|olivedrab|orange|orangered|orchid|pale(goldenrod|green|turquoise|violetred)|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|sandybrown|seashell|sienna|silver|skyblue|slateblue|snow|springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen';
const NAMED = String.raw`${OUTSIDE_URL}(?<![^\[(,:_\s])(${NAMES})(?![^\]),_\s])`;

// #fff, rgb(…) and other color functions, anywhere in a string.
const VALUE = String.raw`${OUTSIDE_URL}(#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})(?![\da-z-])|(?<![a-z-])(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\()`;

// The CSS properties and variables that can hold a color, written as in CSS or in React. Masks are
// left out, because their colors only say what stays visible.
const PROPERTY = String.raw`(--[\w-]+|(?![a-z-]*mask)[a-z-]*(border[a-z-]*|color|fill|stroke|background|image|shadow|filter|outline|decoration|emphasis|rule|caret|list-?style))`;

// Color names in Tailwind's brackets, such as bg-[red] and [color:red].
const UTILITIES =
  '(bg|border)(-[a-z]+)?|text|outline|ring|ring-offset|shadow|fill|stroke|accent|caret|decoration|divide|placeholder|from|via|to|filter|list-image|scrollbar-(thumb|track)';
const ARBITRARY = String.raw`(\b(${UTILITIES})-\[|\[${PROPERTY}:)[^\]\s]*${NAMED}`;

// Color names in a style or an SVG attribute, such as color: 'red' or fill="red".
const KEY = `/^${PROPERTY}$/i`;
const PROPERTIES = `:matches(Property[key.name=${KEY}], Property[key.value=${KEY}], JSXAttribute[name.name=${KEY}])`;

// The end of a link can look like a color, as in href="/icons.svg#add".
const NOT_A_LINK = ':not(JSXAttribute[name.name=/href$/i] *)';

/** Options for `no-restricted-syntax` that reject color values outside the theme. */
export const rawColors = [
  `Literal[value=/${VALUE}|${ARBITRARY}/i]${NOT_A_LINK}`,
  `TemplateElement[value.raw=/${VALUE}|${ARBITRARY}/i]${NOT_A_LINK}`,
  `${PROPERTIES} Literal[value=/${NAMED}/i]`,
  `${PROPERTIES} TemplateElement[value.raw=/${NAMED}/i]`,
].map((selector) => ({ selector, message }));

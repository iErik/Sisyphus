const message = 'Use a named color from styles.css, such as text-muted, not a color value.';

// Every color name in CSS, on its own rather than inside a longer word, a variable or an address.
const NAMES =
  'aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|black|blanchedalmond|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|(dark|light)?(blue|cyan|goldenrod|gr[ae]y|green|salmon|seagreen|slategr[ae]y)|dark(khaki|magenta|olivegreen|orange|orchid|red|slateblue|turquoise|violet)|deeppink|deepskyblue|dimgr[ae]y|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|gold|greenyellow|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lavenderblush|lawngreen|lemonchiffon|light(coral|goldenrodyellow|pink|skyblue|steelblue|yellow)|lime|limegreen|linen|magenta|maroon|medium(aquamarine|blue|orchid|purple|seagreen|slateblue|springgreen|turquoise|violetred)|midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive|olivedrab|orange|orangered|orchid|pale(goldenrod|green|turquoise|violetred)|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|sandybrown|seashell|sienna|silver|skyblue|slateblue|snow|springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen';
const NAMED = String.raw`(?<![^\[(,:_\s])(${NAMES})(?![^\]),_\s])`;

// #fff, rgb(…) and other color functions, anywhere in a string. url(#fade) is a link, not a color.
const VALUE = String.raw`(?<!url\(['"]?)#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})(?![\da-z-])|(?<![a-z-])(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(`;

// Color names in Tailwind's brackets, such as bg-[red] and [color:red].
const UTILITIES =
  'bg|text|border(-[xytrblse])?|outline|ring|ring-offset|inset-ring|shadow|inset-shadow|drop-shadow|text-shadow|fill|stroke|accent|caret|decoration|divide|placeholder|from|via|to';
const ARBITRARY = String.raw`(\b(${UTILITIES})-\[|\[[a-z-]*(color|background|fill|stroke):)[^\]\s]*${NAMED}`;

// Color names in a style or an SVG attribute, such as color: 'red' or fill="red".
const KEY = '/^(color|fill|stroke|background(Image)?|border.*|outline|(box|text)Shadow|.*Color)$/';
const PROPERTIES = `:matches(Property[key.name=${KEY}], Property[key.value=${KEY}], JSXAttribute[name.name=${KEY}])`;

/** Options for `no-restricted-syntax` that reject color values outside the theme. */
export const rawColors = [
  `Literal[value=/${VALUE}|${ARBITRARY}/i]`,
  `TemplateElement[value.raw=/${VALUE}|${ARBITRARY}/i]`,
  `${PROPERTIES} Literal[value=/${NAMED}/i]`,
  `${PROPERTIES} TemplateElement[value.raw=/${NAMED}/i]`,
].map((selector) => ({ selector, message }));

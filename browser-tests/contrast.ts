import { expect, type Locator, type Page } from '@playwright/test';

/** What WCAG asks of normal text. */
const LEAST = 4.5;

/**
 * Fails with every text that's hard to read, and its contrast. `expectAccessible` can't judge text over
 * gradients, so this compares the color of each text with the pixels behind it. Leaves out what's
 * disabled or busy, and everything behind an open window (or outside `scope`, when given).
 */
export async function expectReadable(page: Page, scope?: Locator): Promise<void> {
  // A stylesheet from a script is the only kind that the server's security policy doesn't block.
  const hideText = await page.evaluateHandle(() => {
    const style = new CSSStyleSheet();
    // Some systems give selected text a color of its own.
    style.replaceSync('*, ::placeholder, ::selection { color: transparent !important; }');
    return style;
  });
  const root = scope ? await scope.elementHandle() : null;
  const hasWindow = scope !== undefined || (await page.locator('dialog:modal').count()) > 0;
  const texts = await page.evaluateHandle(findTexts, { root, isFixed: hasWindow });
  expect(await texts.evaluate((found) => found.length)).toBeGreaterThan(0);
  await hideText.evaluate((style) => (document.adoptedStyleSheets = [...document.adoptedStyleSheets, style]));
  // A window or menu stays in place while the page behind it scrolls, so its texts are where the screen shows them.
  const picture = (await page.screenshot({ fullPage: !hasWindow, scale: 'css' })).toString('base64');
  await hideText.evaluate((style) => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== style);
  });
  const contrasts = await texts.evaluate(measure, picture);
  expect(contrasts.filter((entry): entry is { text: string; contrast: number } => entry !== null && entry.contrast < LEAST)).toEqual(
    [],
  );
}

interface FoundText {
  text: string;
  color: string;
  box: { left: number; top: number; right: number; bottom: number };
}

/** Runs in the page, as the next one does. */
function findTexts({ root: given, isFixed }: { root: Element | null; isFixed: boolean }): FoundText[] {
  const root = given ?? document.querySelector('dialog:modal') ?? document.body;
  const [scrolledX, scrolledY] = isFixed ? [0, 0] : [scrollX, scrollY];
  const found: FoundText[] = [];
  /** What's cut off by an element that clips its content, such as a scrolling board or a list of tiles. */
  const clip = (element: Element, box: DOMRect) => {
    const clipped = new DOMRect(box.x, box.y, box.width, box.height);
    for (let node: Element | null = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      const overflowX = style.overflowX !== 'visible';
      const overflowY = style.overflowY !== 'visible';
      if (!overflowX && !overflowY) continue;
      const around = node.getBoundingClientRect();
      const left = overflowX ? Math.max(clipped.left, around.left) : clipped.left;
      const right = overflowX ? Math.min(clipped.right, around.right) : clipped.right;
      const top = overflowY ? Math.max(clipped.top, around.top) : clipped.top;
      const bottom = overflowY ? Math.min(clipped.bottom, around.bottom) : clipped.bottom;
      if (right - left < 2 || bottom - top < 2) return null;
      clipped.x = left;
      clipped.y = top;
      clipped.width = right - left;
      clipped.height = bottom - top;
    }
    return clipped;
  };
  const add = (text: string, element: Element, line: DOMRect, pseudo?: string) => {
    // What a cut-off name hides isn't there to read.
    const around = element.getBoundingClientRect();
    const visible = clip(element, line);
    if (!visible) return;
    const box = {
      left: Math.max(visible.left, around.left) + scrolledX,
      top: Math.max(visible.top, around.top) + scrolledY,
      right: Math.min(visible.right, around.right) + scrolledX,
      bottom: Math.min(visible.bottom, around.bottom) + scrolledY,
    };
    // Text for screen readers alone is in a box of one pixel.
    if (box.right - box.left < 2 || box.bottom - box.top < 2) return;
    found.push({ text, color: getComputedStyle(element, pseudo).color, box });
  };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node instanceof Element ? node : node.parentElement;
    if (!element?.checkVisibility({ visibilityProperty: true }) || element.closest(':disabled, [aria-disabled=true]')) continue;
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      const isEmpty = element.value === '';
      const text = isEmpty ? element.placeholder : element.value;
      const { x, y, width, height } = element.getBoundingClientRect();
      // Without the outline of a focused field, which has the color of the text.
      const inside = new DOMRect(x + 3, y + 3, width - 6, height - 6);
      if (text && element.type !== 'radio') add(text, element, inside, isEmpty ? '::placeholder' : undefined);
    } else if (node instanceof Text && node.data.trim()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const line of range.getClientRects()) add(node.data.trim(), element, line);
    }
  }
  return found;
}

/** The lowest contrast of each text, over all the pixels of its box. Texts outside the picture aren't on screen. */
async function measure(texts: FoundText[], picture: string): Promise<({ text: string; contrast: number } | null)[]> {
  const bytes = Uint8Array.from(atob(picture), (character) => character.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true });
  const swatch = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  if (!canvas || !swatch) throw new Error('This browser can’t read pixels.');
  canvas.drawImage(image, 0, 0);

  const luminance = (color: number[]) => {
    const [red = 0, green = 0, blue = 0] = color.map((part) =>
      part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  return texts.map(({ text, color, box }): { text: string; contrast: number } | null => {
    swatch.clearRect(0, 0, 1, 1);
    swatch.fillStyle = color;
    swatch.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0, alpha = 0] = swatch.getImageData(0, 0, 1, 1).data;
    const x = Math.max(Math.floor(box.left), 0);
    const y = Math.max(Math.floor(box.top), 0);
    const width = Math.min(Math.ceil(box.right), image.width) - x;
    const height = Math.min(Math.ceil(box.bottom), image.height) - y;
    // Something in a part of the page that scrolls sideways may be wholly out of view.
    if (Math.ceil(box.right) <= 0 || Math.ceil(box.bottom) <= 0 || x >= image.width || y >= image.height) return null;
    // Pixels outside the picture would count as black.
    if (width <= 0 || height <= 0) throw new Error(`The picture doesn’t show “${text}”.`);
    const { data } = canvas.getImageData(x, y, width, height);
    let contrast = Infinity;
    for (let at = 0; at < data.length; at += 4) {
      const behind = [...data.slice(at, at + 3)];
      const shown = [red, green, blue].map((part, index) => (part * alpha + (behind[index] ?? 0) * (255 - alpha)) / 255);
      const [darker = 0, lighter = 0] = [luminance(behind), luminance(shown)].sort((a, b) => a - b);
      contrast = Math.min(contrast, (lighter + 0.05) / (darker + 0.05));
    }
    return { text, contrast: Math.round(contrast * 100) / 100 };
  });
}

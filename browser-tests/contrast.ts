import { expect, type Page } from '@playwright/test';

/** What WCAG asks of normal text. */
const LEAST = 4.5;

/**
 * Fails with every text that's hard to read, and its contrast. `expectAccessible` can't judge text over
 * gradients, so this compares the color of each text with the pixels behind it. Leaves out what's
 * disabled or busy, and everything behind an open window.
 */
export async function expectReadable(page: Page): Promise<void> {
  // A stylesheet from a script is the only kind that the server's security policy doesn't block.
  const hideText = await page.evaluateHandle(() => {
    const style = new CSSStyleSheet();
    style.replaceSync('*, ::placeholder { color: transparent !important; }');
    return style;
  });
  const texts = await page.evaluateHandle(findTexts);
  expect(await texts.evaluate((found) => found.length)).toBeGreaterThan(0);
  await hideText.evaluate((style) => (document.adoptedStyleSheets = [...document.adoptedStyleSheets, style]));
  const picture = (await page.screenshot({ fullPage: true, scale: 'css' })).toString('base64');
  await hideText.evaluate((style) => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== style);
  });
  const contrasts = await texts.evaluate(measure, picture);
  expect(contrasts.filter(({ contrast }) => contrast < LEAST)).toEqual([]);
}

interface FoundText {
  text: string;
  color: string;
  box: { left: number; top: number; right: number; bottom: number };
}

/** Runs in the page, as the next one does. */
function findTexts(): FoundText[] {
  const root = document.querySelector('dialog:modal') ?? document.body;
  const found: FoundText[] = [];
  const add = (text: string, element: Element, { left, top, right, bottom }: DOMRect, pseudo?: string) => {
    // What a cut-off name hides isn't there to read.
    const around = element.getBoundingClientRect();
    const box = {
      left: Math.max(left, around.left) + scrollX,
      top: Math.max(top, around.top) + scrollY,
      right: Math.min(right, around.right) + scrollX,
      bottom: Math.min(bottom, around.bottom) + scrollY,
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

/** The lowest contrast of each text, over all the pixels of its box. */
async function measure(texts: FoundText[], picture: string): Promise<{ text: string; contrast: number }[]> {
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
  return texts.map(({ text, color, box }) => {
    swatch.clearRect(0, 0, 1, 1);
    swatch.fillStyle = color;
    swatch.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0, alpha = 0] = swatch.getImageData(0, 0, 1, 1).data;
    const x = Math.floor(box.left);
    const y = Math.floor(box.top);
    const { data } = canvas.getImageData(x, y, Math.ceil(box.right) - x, Math.ceil(box.bottom) - y);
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

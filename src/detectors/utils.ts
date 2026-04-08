import { createHash } from 'crypto';

export function generateElementId(type: string, pageUrl: string, selector: string): string {
  const hash = createHash('md5')
    .update(`${type}:${pageUrl}:${selector}`)
    .digest('hex')
    .substring(0, 8);
  return `${type}_${hash}`;
}

export function sanitizeSelector(selector: string): string {
  return selector.replace(/"/g, '\\"').replace(/\n/g, ' ').trim();
}

export function getElementPath(element: Element): string {
  const parts: string[] = [];
  let current: Element | null = element;

  while (current && current.tagName !== 'HTML') {
    let selector = current.tagName.toLowerCase();
    if (current.id) {
      selector += `#${current.id}`;
    } else if (current.className && typeof current.className === 'string') {
      const classes = current.className.split(' ').filter(c => c).slice(0, 2);
      if (classes.length > 0) {
        selector += '.' + classes.join('.');
      }
    }
    parts.unshift(selector);
    current = current.parentElement;
  }

  return parts.join(' > ');
}

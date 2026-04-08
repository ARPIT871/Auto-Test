import { Page } from 'playwright';
import { DetectedElement } from '../types/index.js';
import { generateElementId } from './utils.js';

export async function detectButtons(page: Page, pageUrl: string): Promise<DetectedElement[]> {
  const buttons: DetectedElement[] = [];

  // Detect <button> elements
  const buttonElements = await page.$$('button');
  for (const element of buttonElements) {
    try {
      const button = await extractButtonInfo(element, page, pageUrl, 'button');
      if (button) buttons.push(button);
    } catch {
      // Skip elements that can't be processed
    }
  }

  // Detect <input type="submit"> and <input type="button">
  const inputButtons = await page.$$('input[type="submit"], input[type="button"]');
  for (const element of inputButtons) {
    try {
      const button = await extractButtonInfo(element, page, pageUrl, 'input');
      if (button) buttons.push(button);
    } catch {
      // Skip elements that can't be processed
    }
  }

  // Detect elements with role="button"
  const roleButtons = await page.$$('[role="button"]');
  for (const element of roleButtons) {
    try {
      const tagName = await element.evaluate(el => el.tagName.toLowerCase());
      if (tagName !== 'button') {
        const button = await extractButtonInfo(element, page, pageUrl, tagName);
        if (button) buttons.push(button);
      }
    } catch {
      // Skip elements that can't be processed
    }
  }

  // Detect clickable links styled as buttons (common pattern)
  const buttonLinks = await page.$$('a.btn, a.button, a[class*="btn-"], a[class*="button-"]');
  for (const element of buttonLinks) {
    try {
      const button = await extractButtonInfo(element, page, pageUrl, 'a');
      if (button) {
        button.type = 'button'; // Treat as button for testing purposes
        buttons.push(button);
      }
    } catch {
      // Skip elements that can't be processed
    }
  }

  return buttons;
}

async function extractButtonInfo(
  element: any,
  page: Page,
  pageUrl: string,
  tagName: string
): Promise<DetectedElement | null> {
  const isVisible = await element.isVisible();
  const isEnabled = await element.isEnabled();

  const text = await element.textContent() || '';
  const trimmedText = text.trim();

  // Get attributes
  const attributes = await element.evaluate((el: Element) => {
    const attrs: Record<string, string> = {};
    for (const attr of el.attributes) {
      attrs[attr.name] = attr.value;
    }
    return attrs;
  });

  // Generate a reliable selector
  const selector = await generateSelector(element, page);

  // Get bounding box
  const box = await element.boundingBox();

  return {
    id: generateElementId('button', pageUrl, selector),
    type: 'button',
    selector,
    text: trimmedText || attributes['value'] || attributes['aria-label'] || '',
    tagName,
    attributes,
    pageUrl,
    isVisible,
    isEnabled,
    boundingBox: box ? {
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height
    } : undefined
  };
}

async function generateSelector(element: any, page: Page): Promise<string> {
  return await element.evaluate((el: Element) => {
    // Helper to check if ID is safe for CSS selector (no special chars like colons from React)
    const isSafeId = (id: string): boolean => {
      return /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(id);
    };

    // Try ID first (only if it's safe - no React-generated IDs with colons)
    if (el.id && isSafeId(el.id)) {
      return `#${el.id}`;
    }

    // Try data-testid
    const testId = el.getAttribute('data-testid') || el.getAttribute('data-test-id');
    if (testId) {
      return `[data-testid="${testId}"]`;
    }

    // Try name attribute for inputs
    const name = el.getAttribute('name');
    if (name && isSafeId(name)) {
      return `${el.tagName.toLowerCase()}[name="${name}"]`;
    }

    // Try aria-label
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel) {
      return `[aria-label="${ariaLabel}"]`;
    }

    // For buttons, prefer text content based selector (more reliable)
    const text = el.textContent?.trim();
    if (text && text.length > 0 && text.length < 50) {
      // Escape special characters in text
      const escapedText = text.replace(/"/g, '\\"').replace(/\n/g, ' ').trim();
      if (escapedText) {
        return `${el.tagName.toLowerCase()}:has-text("${escapedText}")`;
      }
    }

    // Try unique class combination (filter out MUI/styled-components dynamic classes)
    if (el.className && typeof el.className === 'string') {
      const classes = el.className.split(' ').filter((c: string) => {
        // Skip empty, dynamic hashes, and classes with special chars
        return c &&
               !c.includes(':') &&
               !c.match(/^css-[a-z0-9]+/) && // MUI dynamic classes
               !c.match(/^[a-z]+-[a-zA-Z0-9]{5,}$/) && // styled-components hashes
               c.length > 2;
      });
      if (classes.length > 0) {
        const selector = `${el.tagName.toLowerCase()}.${classes.slice(0, 2).join('.')}`;
        if (document.querySelectorAll(selector).length === 1) {
          return selector;
        }
      }
    }

    // Try type attribute for buttons
    const type = el.getAttribute('type');
    if (type && (type === 'submit' || type === 'button')) {
      const typeSelector = `${el.tagName.toLowerCase()}[type="${type}"]`;
      if (document.querySelectorAll(typeSelector).length === 1) {
        return typeSelector;
      }
    }

    // Generate XPath as last resort
    const getXPath = (element: Element): string => {
      const parts: string[] = [];
      let current: Element | null = element;

      while (current && current.nodeType === Node.ELEMENT_NODE) {
        let index = 1;
        let sibling = current.previousSibling;

        while (sibling) {
          if (sibling.nodeType === Node.ELEMENT_NODE && sibling.nodeName === current.nodeName) {
            index++;
          }
          sibling = sibling.previousSibling;
        }

        const tagName = current.nodeName.toLowerCase();
        parts.unshift(`${tagName}[${index}]`);
        current = current.parentElement;
      }

      return '/' + parts.join('/');
    };

    return getXPath(el);
  });
}

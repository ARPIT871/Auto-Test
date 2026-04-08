import { Page } from 'playwright';
import { DetectedElement, LinkInfo } from '../types/index.js';
import { generateElementId } from './utils.js';

export async function detectLinks(page: Page, pageUrl: string): Promise<LinkInfo[]> {
  const links: LinkInfo[] = [];

  const linkElements = await page.$$('a[href]');

  for (const element of linkElements) {
    try {
      const link = await extractLinkInfo(element, pageUrl);
      if (link) links.push(link);
    } catch {
      // Skip elements that can't be processed
    }
  }

  return links;
}

export async function detectNavigationLinks(page: Page, pageUrl: string): Promise<DetectedElement[]> {
  const navLinks: DetectedElement[] = [];

  // Navigation areas
  const navSelectors = [
    'nav a',
    'header a',
    '[role="navigation"] a',
    '.navbar a',
    '.nav a',
    '.menu a',
    '.sidebar a'
  ];

  for (const selector of navSelectors) {
    try {
      const elements = await page.$$(selector);
      for (const element of elements) {
        try {
          const link = await extractLinkElement(element, page, pageUrl);
          if (link) navLinks.push(link);
        } catch {
          // Skip
        }
      }
    } catch {
      // Selector might not exist
    }
  }

  return navLinks;
}

async function extractLinkInfo(element: any, pageUrl: string): Promise<LinkInfo | null> {
  const info = await element.evaluate((el: HTMLAnchorElement, baseUrl: string) => {
    const href = el.href;
    const text = el.textContent?.trim() || el.getAttribute('aria-label') || '';

    // Skip empty or javascript links
    if (!href || href.startsWith('javascript:') || href === '#') {
      return null;
    }

    // Determine if external
    let isExternal = false;
    try {
      const linkUrl = new URL(href, baseUrl);
      const pageBaseUrl = new URL(baseUrl);
      isExternal = linkUrl.hostname !== pageBaseUrl.hostname;
    } catch {
      // Invalid URL
    }

    // Generate selector
    let selector = 'a';
    if (el.id) {
      selector = `#${el.id}`;
    } else if (text) {
      selector = `a:has-text("${text.replace(/"/g, '\\"').substring(0, 50)}")`;
    } else if (el.className) {
      const classes = el.className.split(' ').filter((c: string) => c).slice(0, 2);
      if (classes.length > 0) {
        selector = `a.${classes.join('.')}`;
      }
    }

    return {
      href,
      text,
      selector,
      isExternal
    };
  }, pageUrl);

  if (!info) return null;

  return {
    id: generateElementId('link', pageUrl, info.href),
    href: info.href,
    text: info.text,
    selector: info.selector,
    isExternal: info.isExternal
  };
}

async function extractLinkElement(element: any, page: Page, pageUrl: string): Promise<DetectedElement | null> {
  const isVisible = await element.isVisible();

  const info = await element.evaluate((el: HTMLAnchorElement, baseUrl: string) => {
    const href = el.href;
    const text = el.textContent?.trim() || el.getAttribute('aria-label') || '';

    if (!href || href.startsWith('javascript:') || href === '#') {
      return null;
    }

    let selector = 'a';
    if (el.id) {
      selector = `#${el.id}`;
    } else if (text) {
      selector = `a:has-text("${text.replace(/"/g, '\\"').substring(0, 50)}")`;
    }

    const attrs: Record<string, string> = {};
    for (const attr of el.attributes) {
      attrs[attr.name] = attr.value;
    }

    let isExternal = false;
    try {
      const linkUrl = new URL(href, baseUrl);
      const pageBaseUrl = new URL(baseUrl);
      isExternal = linkUrl.hostname !== pageBaseUrl.hostname;
    } catch {
      // Invalid URL
    }

    return {
      text,
      selector,
      href,
      attrs,
      isExternal
    };
  }, pageUrl);

  if (!info) return null;

  const box = await element.boundingBox();

  return {
    id: generateElementId('link', pageUrl, info.selector),
    type: 'link',
    selector: info.selector,
    text: info.text,
    tagName: 'a',
    attributes: { ...info.attrs, href: info.href, isExternal: String(info.isExternal) },
    pageUrl,
    isVisible,
    isEnabled: true,
    boundingBox: box ? { x: box.x, y: box.y, width: box.width, height: box.height } : undefined
  };
}

export async function getInternalLinks(page: Page, baseUrl: string): Promise<string[]> {
  return await page.evaluate((base: string) => {
    const links: string[] = [];
    const baseHostname = new URL(base).hostname;

    document.querySelectorAll('a[href]').forEach((a) => {
      const href = (a as HTMLAnchorElement).href;
      try {
        const url = new URL(href);
        if (url.hostname === baseHostname && !links.includes(href)) {
          // Remove hash and query for deduplication
          const cleanUrl = `${url.origin}${url.pathname}`;
          if (!links.includes(cleanUrl)) {
            links.push(cleanUrl);
          }
        }
      } catch {
        // Invalid URL
      }
    });

    return links;
  }, baseUrl);
}

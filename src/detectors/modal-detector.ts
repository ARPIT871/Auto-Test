import { Page } from 'playwright';
import { DetectedElement } from '../types/index.js';
import { generateElementId } from './utils.js';

// Common modal/dialog selectors from popular libraries
const MODAL_SELECTORS = [
  // Native dialog
  'dialog[open]',
  // ARIA
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[aria-modal="true"]',
  // Material UI
  '.MuiDialog-root',
  '.MuiModal-root',
  // Bootstrap
  '.modal.show',
  '.modal.fade.show',
  '[data-bs-toggle="modal"]',
  // Ant Design
  '.ant-modal',
  '.ant-drawer',
  // Chakra UI
  '.chakra-modal__content',
  // Headless UI
  '[data-headlessui-state="open"]',
  // Generic patterns
  '.modal',
  '.popup',
  '.overlay',
  '.dialog',
  '[class*="modal"]',
  '[class*="dialog"]',
  '[class*="popup"]'
];

export async function detectModals(page: Page, pageUrl: string): Promise<DetectedElement[]> {
  const modals: DetectedElement[] = [];

  for (const selector of MODAL_SELECTORS) {
    try {
      const elements = await page.$$(selector);
      for (const element of elements) {
        try {
          const isVisible = await element.isVisible();
          if (isVisible) {
            const modal = await extractModalInfo(element, page, pageUrl, selector);
            if (modal) modals.push(modal);
          }
        } catch {
          // Skip elements that can't be processed
        }
      }
    } catch {
      // Selector might be invalid
    }
  }

  return modals;
}

export async function waitForModalAndCapture(
  page: Page,
  pageUrl: string,
  timeout = 5000
): Promise<DetectedElement | null> {
  const startTime = Date.now();

  while (Date.now() - startTime < timeout) {
    for (const selector of MODAL_SELECTORS) {
      try {
        const element = await page.$(selector);
        if (element) {
          const isVisible = await element.isVisible();
          if (isVisible) {
            const modal = await extractModalInfo(element, page, pageUrl, selector);
            if (modal) return modal;
          }
        }
      } catch {
        // Continue checking
      }
    }
    await page.waitForTimeout(100);
  }

  return null;
}

export function getModalSelectors(): string[] {
  return [...MODAL_SELECTORS];
}

async function extractModalInfo(
  element: any,
  page: Page,
  pageUrl: string,
  baseSelector: string
): Promise<DetectedElement | null> {
  const isVisible = await element.isVisible();

  const info = await element.evaluate((el: HTMLElement, baseSel: string) => {
    const text = el.textContent?.trim().substring(0, 200) || '';
    const tagName = el.tagName.toLowerCase();

    const attrs: Record<string, string> = {};
    for (const attr of el.attributes) {
      attrs[attr.name] = attr.value;
    }

    // Try to find modal title
    const titleSelectors = [
      '.modal-title',
      '.dialog-title',
      '[class*="title"]',
      'h1', 'h2', 'h3', 'h4'
    ];

    let title = '';
    for (const sel of titleSelectors) {
      const titleEl = el.querySelector(sel);
      if (titleEl) {
        title = titleEl.textContent?.trim() || '';
        break;
      }
    }

    // Generate unique selector
    let selector = '';
    if (el.id) {
      selector = `#${el.id}`;
    } else {
      selector = baseSel;
    }

    // Find close button
    const closeSelectors = [
      '[aria-label="Close"]',
      '[aria-label="close"]',
      '.close',
      '.close-button',
      '.btn-close',
      '[class*="close"]',
      'button:has-text("×")',
      'button:has-text("X")'
    ];

    let closeButtonSelector = '';
    for (const closeSel of closeSelectors) {
      const closeBtn = el.querySelector(closeSel);
      if (closeBtn) {
        closeButtonSelector = closeSel;
        break;
      }
    }

    return {
      text,
      tagName,
      attrs,
      selector,
      title,
      closeButtonSelector
    };
  }, baseSelector);

  const box = await element.boundingBox();

  return {
    id: generateElementId('modal', pageUrl, info.selector),
    type: 'modal',
    selector: info.selector,
    text: info.title || info.text.substring(0, 100),
    tagName: info.tagName,
    attributes: {
      ...info.attrs,
      modalTitle: info.title,
      closeButtonSelector: info.closeButtonSelector
    },
    pageUrl,
    isVisible,
    isEnabled: true,
    boundingBox: box ? { x: box.x, y: box.y, width: box.width, height: box.height } : undefined
  };
}

export async function detectModalTriggers(page: Page, pageUrl: string): Promise<DetectedElement[]> {
  const triggers: DetectedElement[] = [];

  const triggerSelectors = [
    '[data-toggle="modal"]',
    '[data-bs-toggle="modal"]',
    '[data-target*="modal"]',
    '[onclick*="modal"]',
    '[onclick*="dialog"]',
    'button[class*="modal"]',
    'a[class*="modal"]'
  ];

  for (const selector of triggerSelectors) {
    try {
      const elements = await page.$$(selector);
      for (const element of elements) {
        try {
          const trigger = await extractTriggerInfo(element, page, pageUrl, selector);
          if (trigger) triggers.push(trigger);
        } catch {
          // Skip
        }
      }
    } catch {
      // Selector might be invalid
    }
  }

  return triggers;
}

async function extractTriggerInfo(
  element: any,
  page: Page,
  pageUrl: string,
  baseSelector: string
): Promise<DetectedElement | null> {
  const isVisible = await element.isVisible();
  const isEnabled = await element.isEnabled();

  const info = await element.evaluate((el: HTMLElement) => {
    const text = el.textContent?.trim() || '';
    const tagName = el.tagName.toLowerCase();

    const attrs: Record<string, string> = {};
    for (const attr of el.attributes) {
      attrs[attr.name] = attr.value;
    }

    let selector = tagName;
    if (el.id) {
      selector = `#${el.id}`;
    }

    return {
      text,
      tagName,
      attrs,
      selector
    };
  });

  const box = await element.boundingBox();

  return {
    id: generateElementId('modal-trigger', pageUrl, info.selector),
    type: 'button',
    selector: info.selector,
    text: info.text,
    tagName: info.tagName,
    attributes: { ...info.attrs, isModalTrigger: 'true' },
    pageUrl,
    isVisible,
    isEnabled,
    boundingBox: box ? { x: box.x, y: box.y, width: box.width, height: box.height } : undefined
  };
}

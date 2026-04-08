import { Page } from 'playwright';
import { DetectedElement } from '../types/index.js';
import { generateElementId } from './utils.js';

// Common toast/notification selectors from popular libraries
const TOAST_SELECTORS = [
  // React Toastify
  '.Toastify__toast',
  '.Toastify__toast-container',
  // React Hot Toast
  '[data-sonner-toast]',
  '.react-hot-toast',
  // Material UI
  '.MuiSnackbar-root',
  '.MuiAlert-root',
  // Ant Design
  '.ant-message',
  '.ant-notification',
  '.ant-message-notice',
  // Chakra UI
  '.chakra-toast',
  '.chakra-alert',
  // Bootstrap
  '.toast',
  '.toast-container',
  '.alert:not(.alert-static)',
  // SweetAlert
  '.swal2-popup',
  '.swal2-container',
  // Notistack
  '.notistack-SnackbarContainer',
  '.notistack-Snackbar',
  // Generic patterns
  '[role="alert"]',
  '[role="status"]',
  '.notification',
  '.snackbar',
  '.flash-message',
  '.toast-message',
  '[class*="toast"]',
  '[class*="notification"]',
  '[class*="snackbar"]',
  '[class*="alert-popup"]'
];

export async function detectToasts(page: Page, pageUrl: string): Promise<DetectedElement[]> {
  const toasts: DetectedElement[] = [];

  for (const selector of TOAST_SELECTORS) {
    try {
      const elements = await page.$$(selector);
      for (const element of elements) {
        try {
          const toast = await extractToastInfo(element, page, pageUrl, selector);
          if (toast && toast.isVisible) {
            toasts.push(toast);
          }
        } catch {
          // Skip elements that can't be processed
        }
      }
    } catch {
      // Selector might be invalid
    }
  }

  return toasts;
}

export async function waitForToastAndCapture(
  page: Page,
  pageUrl: string,
  timeout = 5000
): Promise<DetectedElement | null> {
  const startTime = Date.now();

  while (Date.now() - startTime < timeout) {
    for (const selector of TOAST_SELECTORS) {
      try {
        const element = await page.$(selector);
        if (element) {
          const isVisible = await element.isVisible();
          if (isVisible) {
            const toast = await extractToastInfo(element, page, pageUrl, selector);
            if (toast) return toast;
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

export function getToastSelectors(): string[] {
  return [...TOAST_SELECTORS];
}

async function extractToastInfo(
  element: any,
  page: Page,
  pageUrl: string,
  baseSelector: string
): Promise<DetectedElement | null> {
  const isVisible = await element.isVisible();

  const info = await element.evaluate((el: HTMLElement) => {
    const text = el.textContent?.trim() || '';
    const tagName = el.tagName.toLowerCase();

    const attrs: Record<string, string> = {};
    for (const attr of el.attributes) {
      attrs[attr.name] = attr.value;
    }

    // Determine toast type from classes/attributes
    let toastType = 'info';
    const className = el.className?.toLowerCase() || '';
    const role = el.getAttribute('role') || '';

    if (className.includes('success') || className.includes('positive')) {
      toastType = 'success';
    } else if (className.includes('error') || className.includes('danger') || className.includes('negative')) {
      toastType = 'error';
    } else if (className.includes('warning') || className.includes('warn')) {
      toastType = 'warning';
    }

    // Generate unique selector
    let selector = '';
    if (el.id) {
      selector = `#${el.id}`;
    } else {
      selector = baseSelector;
    }

    return {
      text,
      tagName,
      attrs,
      selector,
      toastType
    };
  }, baseSelector);

  const box = await element.boundingBox();

  return {
    id: generateElementId('toast', pageUrl, info.selector),
    type: 'toast',
    selector: info.selector,
    text: info.text,
    tagName: info.tagName,
    attributes: { ...info.attrs, toastType: info.toastType },
    pageUrl,
    isVisible,
    isEnabled: true,
    boundingBox: box ? { x: box.x, y: box.y, width: box.width, height: box.height } : undefined
  };
}

export async function setupToastObserver(page: Page): Promise<void> {
  await page.evaluate((selectors) => {
    (window as any).__toastHistory = [];

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node instanceof HTMLElement) {
            for (const selector of selectors) {
              if (node.matches?.(selector) || node.querySelector?.(selector)) {
                (window as any).__toastHistory.push({
                  text: node.textContent?.trim(),
                  timestamp: Date.now(),
                  selector
                });
              }
            }
          }
        }
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    (window as any).__toastObserver = observer;
  }, TOAST_SELECTORS);
}

export async function getToastHistory(page: Page): Promise<Array<{ text: string; timestamp: number; selector: string }>> {
  return await page.evaluate(() => {
    return (window as any).__toastHistory || [];
  });
}

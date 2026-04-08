import { Page } from 'playwright';

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function waitForNetworkIdle(page: Page, timeout = 5000): Promise<void> {
  try {
    await page.waitForLoadState('networkidle', { timeout });
  } catch {
    // Timeout is acceptable - page might have continuous network activity
  }
}

export async function waitForElement(
  page: Page,
  selector: string,
  timeout = 5000
): Promise<boolean> {
  try {
    await page.waitForSelector(selector, { timeout, state: 'visible' });
    return true;
  } catch {
    return false;
  }
}

export async function waitForToast(
  page: Page,
  selectors: string[] = [
    '.toast',
    '.Toastify',
    '[role="alert"]',
    '.notification',
    '.snackbar',
    '.MuiSnackbar-root',
    '.ant-message',
    '.chakra-toast'
  ],
  timeout = 5000
): Promise<string | null> {
  const startTime = Date.now();

  while (Date.now() - startTime < timeout) {
    for (const selector of selectors) {
      try {
        const element = await page.$(selector);
        if (element) {
          const isVisible = await element.isVisible();
          if (isVisible) {
            const text = await element.textContent();
            return text;
          }
        }
      } catch {
        // Continue checking other selectors
      }
    }
    await sleep(100);
  }

  return null;
}

export async function waitForModalClose(
  page: Page,
  selector: string,
  timeout = 5000
): Promise<boolean> {
  try {
    await page.waitForSelector(selector, { state: 'hidden', timeout });
    return true;
  } catch {
    return false;
  }
}

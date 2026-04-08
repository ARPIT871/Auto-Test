import { Page } from 'playwright';
import { mkdir } from 'fs/promises';
import { join, dirname } from 'path';

export async function captureScreenshot(
  page: Page,
  name: string,
  outputDir: string
): Promise<string> {
  const screenshotsDir = join(outputDir, 'screenshots');
  await mkdir(screenshotsDir, { recursive: true });

  const timestamp = Date.now();
  const filename = `${name.replace(/[^a-zA-Z0-9]/g, '_')}_${timestamp}.png`;
  const filepath = join(screenshotsDir, filename);

  await page.screenshot({ path: filepath, fullPage: false });

  return filepath;
}

export async function captureFullPageScreenshot(
  page: Page,
  name: string,
  outputDir: string
): Promise<string> {
  const screenshotsDir = join(outputDir, 'screenshots');
  await mkdir(screenshotsDir, { recursive: true });

  const timestamp = Date.now();
  const filename = `${name.replace(/[^a-zA-Z0-9]/g, '_')}_full_${timestamp}.png`;
  const filepath = join(screenshotsDir, filename);

  await page.screenshot({ path: filepath, fullPage: true });

  return filepath;
}

export async function captureElementScreenshot(
  page: Page,
  selector: string,
  name: string,
  outputDir: string
): Promise<string | null> {
  const screenshotsDir = join(outputDir, 'screenshots');
  await mkdir(screenshotsDir, { recursive: true });

  try {
    const element = await page.$(selector);
    if (!element) return null;

    const timestamp = Date.now();
    const filename = `${name.replace(/[^a-zA-Z0-9]/g, '_')}_element_${timestamp}.png`;
    const filepath = join(screenshotsDir, filename);

    await element.screenshot({ path: filepath });

    return filepath;
  } catch {
    return null;
  }
}

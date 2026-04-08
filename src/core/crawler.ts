import { chromium, Browser, Page, BrowserContext } from 'playwright';
import { Config, PageAnalysis, CrawlResult, DetectedElement, FormInfo, LinkInfo } from '../types/index.js';
import {
  detectButtons,
  detectForms,
  detectInputs,
  detectToasts,
  detectLinks,
  detectNavigationLinks,
  detectModals,
  detectModalTriggers,
  getInternalLinks,
  setupToastObserver
} from '../detectors/index.js';
import { captureFullPageScreenshot } from '../utils/screenshot.js';
import { waitForNetworkIdle } from '../utils/wait.js';
import { logger } from '../utils/logger.js';

export class Crawler {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private config: Config;
  private visitedUrls: Set<string> = new Set();
  private pages: PageAnalysis[] = [];

  constructor(config: Config) {
    this.config = config;
  }

  async initialize(): Promise<void> {
    logger.debug('Launching browser...');
    this.browser = await chromium.launch({
      headless: this.config.headless
    });

    this.context = await this.browser.newContext({
      viewport: { width: 1920, height: 1080 },
      userAgent: 'AutoTest/1.0 (AI Testing Tool)'
    });

    // Apply authentication if configured
    if (this.config.auth?.cookies) {
      const cookies = JSON.parse(this.config.auth.cookies);
      await this.context.addCookies(cookies);
    }
  }

  async crawl(): Promise<CrawlResult> {
    const startTime = Date.now();

    if (!this.context) {
      await this.initialize();
    }

    logger.info(`Starting crawl of ${this.config.url}`);
    logger.info(`Max depth: ${this.config.depth}`);

    await this.crawlPage(this.config.url, 0);

    const duration = Date.now() - startTime;
    const totalElements = this.pages.reduce((sum, page) => sum + page.elements.length, 0);

    logger.success(`Crawl complete! Found ${this.pages.length} pages, ${totalElements} elements`);

    return {
      pages: this.pages,
      totalElements,
      totalPages: this.pages.length,
      duration
    };
  }

  private async crawlPage(url: string, depth: number): Promise<void> {
    // Normalize URL
    const normalizedUrl = this.normalizeUrl(url);

    // Skip if already visited or max depth reached
    if (this.visitedUrls.has(normalizedUrl) || depth > this.config.depth) {
      return;
    }

    this.visitedUrls.add(normalizedUrl);
    logger.debug(`Crawling [depth=${depth}]: ${normalizedUrl}`);

    const page = await this.context!.newPage();

    try {
      // Navigate to page
      await page.goto(normalizedUrl, {
        waitUntil: 'domcontentloaded',
        timeout: this.config.timeout
      });

      await waitForNetworkIdle(page, 3000);

      // Setup toast observer for detecting toasts during interactions
      await setupToastObserver(page);

      // Analyze the page
      const analysis = await this.analyzePage(page, normalizedUrl);
      this.pages.push(analysis);

      logger.info(`  Found ${analysis.elements.length} elements on ${new URL(normalizedUrl).pathname}`);

      // Get internal links for further crawling
      if (depth < this.config.depth) {
        const links = await getInternalLinks(page, this.config.url);
        for (const link of links) {
          await this.crawlPage(link, depth + 1);
        }
      }
    } catch (error) {
      logger.warn(`Failed to crawl ${normalizedUrl}: ${error}`);
    } finally {
      await page.close();
    }
  }

  private async analyzePage(page: Page, url: string): Promise<PageAnalysis> {
    const title = await page.title();
    const elements: DetectedElement[] = [];
    const forms: FormInfo[] = [];
    const links: LinkInfo[] = [];

    // Detect all element types based on configured sections
    if (this.shouldDetect('buttons')) {
      const buttons = await detectButtons(page, url);
      elements.push(...buttons);
      logger.debug(`  - ${buttons.length} buttons`);
    }

    if (this.shouldDetect('forms')) {
      const detectedForms = await detectForms(page, url);
      forms.push(...detectedForms);

      const inputs = await detectInputs(page, url);
      elements.push(...inputs);
      logger.debug(`  - ${detectedForms.length} forms, ${inputs.length} inputs`);
    }

    if (this.shouldDetect('toasts')) {
      const toasts = await detectToasts(page, url);
      elements.push(...toasts);
      logger.debug(`  - ${toasts.length} visible toasts`);
    }

    if (this.shouldDetect('navigation')) {
      const detectedLinks = await detectLinks(page, url);
      links.push(...detectedLinks);

      const navLinks = await detectNavigationLinks(page, url);
      elements.push(...navLinks);
      logger.debug(`  - ${detectedLinks.length} links, ${navLinks.length} nav links`);
    }

    if (this.shouldDetect('modals')) {
      const modals = await detectModals(page, url);
      elements.push(...modals);

      const triggers = await detectModalTriggers(page, url);
      elements.push(...triggers);
      logger.debug(`  - ${modals.length} modals, ${triggers.length} modal triggers`);
    }

    // Capture screenshot
    let screenshot: string | undefined;
    try {
      screenshot = await captureFullPageScreenshot(page, `page_${this.pages.length}`, this.config.outputDir);
    } catch {
      // Screenshot capture failed, continue without it
    }

    return {
      url,
      title,
      elements,
      forms,
      links,
      screenshot,
      timestamp: new Date()
    };
  }

  private shouldDetect(section: string): boolean {
    return this.config.sections.length === 0 || this.config.sections.includes(section);
  }

  private normalizeUrl(url: string): string {
    try {
      const parsed = new URL(url);
      // Remove trailing slash, hash, and normalize
      let normalized = `${parsed.origin}${parsed.pathname}`;
      if (normalized.endsWith('/') && normalized.length > 1) {
        normalized = normalized.slice(0, -1);
      }
      return normalized;
    } catch {
      return url;
    }
  }

  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.context = null;
    }
  }

  getPage(): Page | null {
    return null; // Pages are created and closed during crawling
  }

  async getNewPage(): Promise<Page> {
    if (!this.context) {
      await this.initialize();
    }
    return await this.context!.newPage();
  }

  getVisitedUrls(): string[] {
    return Array.from(this.visitedUrls);
  }
}

import { Page, Browser, BrowserContext, chromium } from 'playwright';
import { Config, TestCase, TestResult, StepResult, TestStatus, TestStep } from '../types/index.js';
import { captureScreenshot } from '../utils/screenshot.js';
import { waitForToast, waitForElement, sleep } from '../utils/wait.js';
import { setupToastObserver, getToastHistory } from '../detectors/toast-detector.js';
import { logger } from '../utils/logger.js';

export class TestExecutor {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private config: Config;
  private results: TestResult[] = [];

  constructor(config: Config) {
    this.config = config;
  }

  async initialize(): Promise<void> {
    logger.debug('Initializing test executor...');

    this.browser = await chromium.launch({
      headless: this.config.headless
    });

    this.context = await this.browser.newContext({
      viewport: { width: 1920, height: 1080 },
      userAgent: 'AutoTest/1.0 (AI Testing Tool)'
    });

    // Apply authentication
    if (this.config.auth?.cookies) {
      try {
        const cookies = JSON.parse(this.config.auth.cookies);
        await this.context.addCookies(cookies);
      } catch (error) {
        logger.warn('Failed to parse auth cookies');
      }
    }

    this.page = await this.context.newPage();

    // Setup toast observer
    this.page.on('load', async () => {
      try {
        await setupToastObserver(this.page!);
      } catch {
        // Toast observer setup failed, not critical
      }
    });
  }

  async executeTests(testCases: TestCase[]): Promise<TestResult[]> {
    if (!this.page) {
      await this.initialize();
    }

    logger.info(`Executing ${testCases.length} tests...`);
    logger.divider();

    for (let i = 0; i < testCases.length; i++) {
      const testCase = testCases[i];
      logger.info(`[${i + 1}/${testCases.length}] ${testCase.name}`);

      const result = await this.executeTest(testCase);
      this.results.push(result);

      if (result.status === 'passed') {
        logger.test('pass', testCase.name);
      } else if (result.status === 'failed') {
        logger.test('fail', `${testCase.name} - ${result.error}`);
      } else {
        logger.test('skip', testCase.name);
      }
    }

    logger.divider();
    return this.results;
  }

  private async executeTest(testCase: TestCase): Promise<TestResult> {
    const startTime = Date.now();
    const stepResults: StepResult[] = [];
    const screenshots: string[] = [];

    let status: TestStatus = 'passed';
    let error: string | undefined;

    for (let stepIndex = 0; stepIndex < testCase.steps.length; stepIndex++) {
      const step = testCase.steps[stepIndex];
      const stepResult = await this.executeStep(step, testCase.id, stepIndex);
      stepResults.push(stepResult);

      if (stepResult.screenshot) {
        screenshots.push(stepResult.screenshot);
      }

      if (stepResult.status === 'failed') {
        status = 'failed';
        error = stepResult.error;
        break;
      }
    }

    return {
      testCase,
      status,
      duration: Date.now() - startTime,
      error,
      screenshots,
      steps: stepResults,
      timestamp: new Date()
    };
  }

  private async executeStep(step: TestStep, testId: string, stepIndex: number): Promise<StepResult> {
    const startTime = Date.now();
    let status: TestStatus = 'passed';
    let error: string | undefined;
    let screenshot: string | undefined;

    try {
      await this.performAction(step);

      // Capture screenshot after interactive actions
      const interactiveActions = ['click', 'fill', 'check', 'uncheck', 'select', 'hover'];
      if (interactiveActions.includes(step.action) && this.page) {
        try {
          // Highlight the element briefly before screenshot
          if (step.selector) {
            await this.highlightElement(step.selector);
          }

          const actionName = `${testId}_step${stepIndex}_${step.action}`;
          screenshot = await captureScreenshot(
            this.page,
            actionName,
            this.config.outputDir
          );

          // Remove highlight
          if (step.selector) {
            await this.removeHighlight(step.selector);
          }
        } catch {
          // Screenshot capture failed, not critical
        }
      }
    } catch (e) {
      status = 'failed';
      error = e instanceof Error ? e.message : String(e);

      // Capture failure screenshot
      if (this.page) {
        try {
          const failName = `${testId}_step${stepIndex}_FAILED`;
          screenshot = await captureScreenshot(this.page, failName, this.config.outputDir);
        } catch {
          // Screenshot capture failed
        }
      }
    }

    return {
      step,
      status,
      duration: Date.now() - startTime,
      error,
      screenshot
    };
  }

  private async highlightElement(selector: string): Promise<void> {
    if (!this.page) return;
    try {
      await this.page.evaluate((sel) => {
        const el = document.querySelector(sel) as HTMLElement;
        if (el) {
          el.setAttribute('data-autotest-original-outline', el.style.outline || '');
          el.setAttribute('data-autotest-original-box-shadow', el.style.boxShadow || '');
          el.style.outline = '3px solid #ff0000';
          el.style.boxShadow = '0 0 10px rgba(255, 0, 0, 0.5)';
        }
      }, selector);
    } catch {
      // Element might not exist, ignore
    }
  }

  private async removeHighlight(selector: string): Promise<void> {
    if (!this.page) return;
    try {
      await this.page.evaluate((sel) => {
        const el = document.querySelector(sel) as HTMLElement;
        if (el) {
          el.style.outline = el.getAttribute('data-autotest-original-outline') || '';
          el.style.boxShadow = el.getAttribute('data-autotest-original-box-shadow') || '';
          el.removeAttribute('data-autotest-original-outline');
          el.removeAttribute('data-autotest-original-box-shadow');
        }
      }, selector);
    } catch {
      // Element might not exist, ignore
    }
  }

  private async performAction(step: TestStep): Promise<void> {
    if (!this.page) throw new Error('Browser not initialized');

    const timeout = this.config.timeout;

    switch (step.action) {
      case 'navigate':
        await this.page.goto(step.value!, { waitUntil: 'domcontentloaded', timeout });
        await sleep(500); // Brief wait for dynamic content
        break;

      case 'click':
        await this.page.click(step.selector!, { timeout });
        await sleep(300); // Wait for potential UI updates
        break;

      case 'fill':
        await this.page.fill(step.selector!, step.value!, { timeout });
        break;

      case 'select':
        await this.page.selectOption(step.selector!, step.value!, { timeout });
        break;

      case 'check':
        await this.page.check(step.selector!, { timeout });
        break;

      case 'uncheck':
        await this.page.uncheck(step.selector!, { timeout });
        break;

      case 'hover':
        await this.page.hover(step.selector!, { timeout });
        break;

      case 'wait':
        await sleep(parseInt(step.value!) || 1000);
        break;

      case 'waitForSelector':
        await this.page.waitForSelector(step.selector!, { state: 'visible', timeout });
        break;

      case 'waitForToast':
        const toastText = await waitForToast(this.page, undefined, timeout);
        if (!toastText) {
          throw new Error('Toast notification did not appear');
        }
        break;

      case 'assertVisible':
        const isVisible = await this.page.isVisible(step.selector!);
        if (!isVisible) {
          throw new Error(`Element not visible: ${step.selector}`);
        }
        break;

      case 'assertText':
        const elementText = await this.page.textContent(step.selector!);
        if (!elementText?.includes(step.value!)) {
          throw new Error(`Expected text "${step.value}" not found in "${elementText}"`);
        }
        break;

      case 'assertValue':
        const inputValue = await this.page.inputValue(step.selector!);
        if (inputValue !== step.value) {
          throw new Error(`Expected value "${step.value}" but got "${inputValue}"`);
        }
        break;

      case 'assertUrl':
        const currentUrl = this.page.url();
        if (!currentUrl.includes(step.value!)) {
          throw new Error(`Expected URL to contain "${step.value}" but got "${currentUrl}"`);
        }
        break;

      case 'screenshot':
        await captureScreenshot(this.page, step.value || 'step', this.config.outputDir);
        break;

      default:
        throw new Error(`Unknown action: ${step.action}`);
    }
  }

  async close(): Promise<void> {
    if (this.page) {
      await this.page.close();
      this.page = null;
    }
    if (this.context) {
      await this.context.close();
      this.context = null;
    }
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }

  getResults(): TestResult[] {
    return this.results;
  }

  async getToastHistory(): Promise<Array<{ text: string; timestamp: number; selector: string }>> {
    if (!this.page) return [];
    return await getToastHistory(this.page);
  }
}

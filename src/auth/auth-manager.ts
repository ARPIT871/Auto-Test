import { chromium, Browser, BrowserContext, Page } from 'playwright';
import { AuthConfig } from '../types/index.js';
import { saveSession, getSession } from '../core/config.js';
import { logger } from '../utils/logger.js';
import { sleep, waitForElement } from '../utils/wait.js';

export class AuthManager {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;

  async initialize(): Promise<void> {
    this.browser = await chromium.launch({
      headless: false // Show browser for auth flow
    });

    this.context = await this.browser.newContext({
      viewport: { width: 1280, height: 720 }
    });

    this.page = await this.context.newPage();
  }

  async login(config: AuthConfig): Promise<string> {
    if (!this.page) {
      await this.initialize();
    }

    if (!config.loginUrl) {
      throw new Error('Login URL is required');
    }

    logger.info(`Navigating to login page: ${config.loginUrl}`);
    await this.page!.goto(config.loginUrl, { waitUntil: 'networkidle' });

    // Try to find and fill login form
    const loginFilled = await this.fillLoginForm(config);

    if (!loginFilled) {
      logger.info('Could not auto-fill login form. Please log in manually...');
      logger.info('Press Enter when login is complete.');

      // Wait for manual login
      await this.waitForManualLogin();
    }

    // Get cookies after login
    const cookies = await this.context!.cookies();
    const cookiesJson = JSON.stringify(cookies);

    // Save session if requested
    if (config.sessionName) {
      saveSession(config.sessionName, cookiesJson);
      logger.success(`Session saved as "${config.sessionName}"`);
    }

    return cookiesJson;
  }

  private async fillLoginForm(config: AuthConfig): Promise<boolean> {
    if (!this.page || !config.username || !config.password) {
      return false;
    }

    try {
      // Common username/email field selectors
      const usernameSelectors = [
        'input[type="email"]',
        'input[name="email"]',
        'input[name="username"]',
        'input[name="user"]',
        'input[id="email"]',
        'input[id="username"]',
        'input[autocomplete="email"]',
        'input[autocomplete="username"]',
        '#login-email',
        '#login-username'
      ];

      // Common password field selectors
      const passwordSelectors = [
        'input[type="password"]',
        'input[name="password"]',
        'input[id="password"]',
        '#login-password'
      ];

      // Find and fill username
      let usernameFilled = false;
      for (const selector of usernameSelectors) {
        try {
          if (await this.page.isVisible(selector)) {
            await this.page.fill(selector, config.username);
            usernameFilled = true;
            logger.debug(`Filled username in ${selector}`);
            break;
          }
        } catch {
          // Try next selector
        }
      }

      if (!usernameFilled) {
        logger.debug('Could not find username field');
        return false;
      }

      // Find and fill password
      let passwordFilled = false;
      for (const selector of passwordSelectors) {
        try {
          if (await this.page.isVisible(selector)) {
            await this.page.fill(selector, config.password);
            passwordFilled = true;
            logger.debug(`Filled password in ${selector}`);
            break;
          }
        } catch {
          // Try next selector
        }
      }

      if (!passwordFilled) {
        logger.debug('Could not find password field');
        return false;
      }

      // Find and click submit button
      const submitSelectors = [
        'button[type="submit"]',
        'input[type="submit"]',
        'button:has-text("Log in")',
        'button:has-text("Login")',
        'button:has-text("Sign in")',
        'button:has-text("Submit")',
        '.login-button',
        '#login-submit'
      ];

      for (const selector of submitSelectors) {
        try {
          if (await this.page.isVisible(selector)) {
            await this.page.click(selector);
            logger.debug(`Clicked submit button: ${selector}`);

            // Wait for navigation or response
            await sleep(2000);
            await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});

            return true;
          }
        } catch {
          // Try next selector
        }
      }

      logger.debug('Could not find submit button');
      return false;
    } catch (error) {
      logger.debug(`Error during auto-fill: ${error}`);
      return false;
    }
  }

  private async waitForManualLogin(): Promise<void> {
    // In a real CLI, we would wait for user input
    // For now, wait for URL change or specific element
    const initialUrl = this.page!.url();

    logger.info('Waiting for login to complete...');

    // Wait up to 5 minutes for login
    const timeout = 5 * 60 * 1000;
    const startTime = Date.now();

    while (Date.now() - startTime < timeout) {
      await sleep(1000);

      const currentUrl = this.page!.url();

      // Check if URL changed (likely redirected after login)
      if (currentUrl !== initialUrl && !currentUrl.includes('login')) {
        logger.success('Login detected!');
        return;
      }

      // Check for common post-login elements
      const postLoginSelectors = [
        '[data-testid="user-menu"]',
        '.user-avatar',
        '.user-profile',
        '.logout-button',
        'button:has-text("Logout")',
        'button:has-text("Sign out")'
      ];

      for (const selector of postLoginSelectors) {
        try {
          if (await this.page!.isVisible(selector)) {
            logger.success('Login detected!');
            return;
          }
        } catch {
          // Continue checking
        }
      }
    }

    throw new Error('Login timeout - please try again');
  }

  async loadSession(sessionName: string): Promise<string | null> {
    const session = getSession(sessionName);
    if (!session) {
      return null;
    }
    return session.cookies;
  }

  async close(): Promise<void> {
    if (this.page) await this.page.close();
    if (this.context) await this.context.close();
    if (this.browser) await this.browser.close();

    this.page = null;
    this.context = null;
    this.browser = null;
  }
}

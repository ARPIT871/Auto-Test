import { Page } from 'playwright';
import { AuthConfig } from '../types/index.js';
import { logger } from '../utils/logger.js';
import { sleep } from '../utils/wait.js';

export interface LoginResult {
  success: boolean;
  error?: string;
  redirectUrl?: string;
}

export async function handleLogin(page: Page, config: AuthConfig): Promise<LoginResult> {
  if (!config.loginUrl || !config.username || !config.password) {
    return {
      success: false,
      error: 'Missing login credentials'
    };
  }

  try {
    logger.info('Attempting automated login...');

    // Navigate to login page
    await page.goto(config.loginUrl, { waitUntil: 'networkidle' });

    // Find and fill form fields
    const usernameField = await findUsernameField(page);
    const passwordField = await findPasswordField(page);

    if (!usernameField || !passwordField) {
      return {
        success: false,
        error: 'Could not find login form fields'
      };
    }

    // Fill credentials
    await page.fill(usernameField, config.username);
    await page.fill(passwordField, config.password);

    // Find and click submit
    const submitButton = await findSubmitButton(page);
    if (!submitButton) {
      return {
        success: false,
        error: 'Could not find submit button'
      };
    }

    // Click and wait for navigation
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle', timeout: 30000 }).catch(() => {}),
      page.click(submitButton)
    ]);

    await sleep(1000);

    // Check if login was successful
    const currentUrl = page.url();
    const isStillOnLoginPage = currentUrl.toLowerCase().includes('login') ||
                               currentUrl.toLowerCase().includes('signin');

    if (isStillOnLoginPage) {
      // Check for error messages
      const errorSelectors = [
        '.error',
        '.alert-danger',
        '.login-error',
        '[role="alert"]',
        '.invalid-feedback'
      ];

      for (const selector of errorSelectors) {
        try {
          const errorEl = await page.$(selector);
          if (errorEl && await errorEl.isVisible()) {
            const errorText = await errorEl.textContent();
            return {
              success: false,
              error: errorText?.trim() || 'Login failed'
            };
          }
        } catch {
          // Continue checking
        }
      }

      return {
        success: false,
        error: 'Login failed - still on login page'
      };
    }

    logger.success('Login successful!');
    return {
      success: true,
      redirectUrl: currentUrl
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown login error'
    };
  }
}

async function findUsernameField(page: Page): Promise<string | null> {
  const selectors = [
    'input[type="email"]',
    'input[name="email"]',
    'input[name="username"]',
    'input[name="user"]',
    'input[id="email"]',
    'input[id="username"]',
    'input[autocomplete="email"]',
    'input[autocomplete="username"]'
  ];

  for (const selector of selectors) {
    try {
      if (await page.isVisible(selector)) {
        return selector;
      }
    } catch {
      // Try next
    }
  }

  return null;
}

async function findPasswordField(page: Page): Promise<string | null> {
  const selectors = [
    'input[type="password"]',
    'input[name="password"]',
    'input[id="password"]'
  ];

  for (const selector of selectors) {
    try {
      if (await page.isVisible(selector)) {
        return selector;
      }
    } catch {
      // Try next
    }
  }

  return null;
}

async function findSubmitButton(page: Page): Promise<string | null> {
  const selectors = [
    'button[type="submit"]',
    'input[type="submit"]',
    'button:has-text("Log in")',
    'button:has-text("Login")',
    'button:has-text("Sign in")',
    'button:has-text("Submit")'
  ];

  for (const selector of selectors) {
    try {
      if (await page.isVisible(selector)) {
        return selector;
      }
    } catch {
      // Try next
    }
  }

  return null;
}

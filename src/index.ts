#!/usr/bin/env node

import { Command } from 'commander';
import ora from 'ora';
import chalk from 'chalk';
import { mkdir } from 'fs/promises';
import { join } from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';

import { Config, TestReport, SectionReport, TestResult, AIProvider, ApiTestResult, ApiEndpoint } from './types/index.js';
import { getConfig, setApiKey, getApiKey, getOutputDir, listSessions, getOllamaConfig, setOllamaConfig } from './core/config.js';
import { Crawler } from './core/crawler.js';
import { Analyzer } from './core/analyzer.js';
import { TestGenerator } from './core/test-generator.js';
import { TestExecutor } from './core/test-executor.js';
import { AuthManager } from './auth/auth-manager.js';
import { loadSession, removeSession } from './auth/session-store.js';
import { ConsoleReporter } from './reporters/console-reporter.js';
import { JsonReporter } from './reporters/json-reporter.js';
import { HtmlReporter } from './reporters/html-reporter.js';
import { NetworkInterceptor, ApiTestGenerator, ApiTestExecutor } from './api/index.js';
import { ActionRecorder, listFlows, loadFlow } from './core/action-recorder.js';
import { ActionReplayer } from './core/action-replayer.js';
import { CodebaseAnalyzer } from './core/codebase-analyzer.js';
import { CodeTestGenerator } from './core/code-test-generator.js';
import { OllamaProvider } from './ai/ollama-client.js';
import { logger } from './utils/logger.js';

const execAsync = promisify(exec);

const program = new Command();

program
  .name('autotest')
  .description('AI-powered web application testing tool')
  .version('1.0.0');

// Main run command
program
  .command('run <url>')
  .description('Run automated tests on a URL')
  .option('-d, --depth <number>', 'Crawl depth', '2')
  .option('--ai <provider>', 'AI provider (claude, openai, gemini, or ollama)', 'claude')
  .option('-s, --sections <sections>', 'Test sections (comma-separated)', 'buttons,forms,toasts,navigation')
  .option('--headless', 'Run in headless mode', true)
  .option('--no-headless', 'Run with visible browser')
  .option('--timeout <ms>', 'Timeout in milliseconds', '30000')
  .option('-o, --output <dir>', 'Output directory', './autotest-results')
  .option('--login-url <url>', 'Login page URL for authentication')
  .option('-u, --username <username>', 'Login username')
  .option('-p, --password <password>', 'Login password')
  .option('--session <name>', 'Use saved session')
  .option('--auth-cookie <cookie>', 'Authentication cookie JSON')
  .option('--interactive-auth', 'Pause for manual OAuth/SSO login (Google, Cloudflare, etc.)')
  .option('--format <formats>', 'Report formats (comma-separated: html,json,console)', 'html,console')
  .option('--api', 'Include API testing (capture and test network requests)')
  .option('-v, --verbose', 'Verbose output')
  .action(async (url: string, options: any) => {
    await runTests(url, options);
  });

// API Test command
program
  .command('api <url>')
  .description('Run API tests by intercepting network requests')
  .option('--headless', 'Run in headless mode', true)
  .option('--no-headless', 'Run with visible browser')
  .option('--timeout <ms>', 'Timeout in milliseconds', '30000')
  .option('-o, --output <dir>', 'Output directory', './autotest-results')
  .option('--login-url <url>', 'Login page URL for authentication')
  .option('-u, --username <username>', 'Login username')
  .option('-p, --password <password>', 'Login password')
  .option('--session <name>', 'Use saved session')
  .option('--interactive-auth', 'Pause for manual OAuth/SSO login (Google, Cloudflare, etc.)')
  .option('--format <formats>', 'Report formats (comma-separated: html,json,console)', 'html,console')
  .option('-v, --verbose', 'Verbose output')
  .action(async (url: string, options: any) => {
    await runApiTests(url, options);
  });

// Record command - record user actions for replay
program
  .command('record <url>')
  .description('Record user actions for later replay')
  .option('--interactive-auth', 'Pause for manual OAuth/SSO login')
  .option('--save <name>', 'Name for the recorded flow', 'flow_' + Date.now())
  .option('--flow-dir <dir>', 'Directory to save flows', './test-flows')
  .option('-o, --output <dir>', 'Output directory for screenshots', './test-flows')
  .option('--timeout <ms>', 'Timeout in milliseconds', '60000')
  .option('--session <name>', 'Use saved session (skip login)')
  .option('--save-session <name>', 'Save session after login for reuse')
  .option('-v, --verbose', 'Verbose output')
  .action(async (url: string, options: any) => {
    await recordFlow(url, options);
  });

// Replay command - replay recorded flows
program
  .command('replay <flows...>')
  .description('Replay one or more recorded flows')
  .option('--flow-dir <dir>', 'Directory containing flows', './test-flows')
  .option('-o, --output <dir>', 'Output directory for results', './autotest-results')
  .option('--interactive-auth', 'Pause for manual login before replay')
  .option('--session <name>', 'Use saved session (skip login)')
  .option('--timeout <ms>', 'Timeout in milliseconds', '30000')
  .option('-v, --verbose', 'Verbose output')
  .action(async (flows: string[], options: any) => {
    await replayFlows(flows, options);
  });

// Flows command - list saved flows
program
  .command('flows')
  .description('List all saved test flows')
  .option('--flow-dir <dir>', 'Directory containing flows', './test-flows')
  .option('--delete <name>', 'Delete a flow by name')
  .action(async (options: any) => {
    await manageFlows(options);
  });

// Crawl only command
program
  .command('crawl <url>')
  .description('Crawl a URL and analyze elements (no testing)')
  .option('-d, --depth <number>', 'Crawl depth', '2')
  .option('-o, --output <file>', 'Output file for analysis', 'analysis.json')
  .option('-v, --verbose', 'Verbose output')
  .action(async (url: string, options: any) => {
    await crawlOnly(url, options);
  });

// Login command - supports interactive OAuth/SSO
program
  .command('login <url>')
  .description('Authenticate and save session (supports OAuth/SSO)')
  .option('-u, --username <username>', 'Login username')
  .option('-p, --password <password>', 'Login password')
  .option('--interactive-auth', 'Pause for manual OAuth/SSO login (Google, etc.)')
  .option('--save-session <name>', 'Save session with name', 'default')
  .action(async (url: string, options: any) => {
    await loginAndSave(url, options);
  });

// Config command
program
  .command('config')
  .description('Manage configuration')
  .option('--set-key <provider>', 'Set API key (claude, openai, or gemini)')
  .option('--ollama-url <url>', 'Set Ollama base URL (default: http://localhost:11434)')
  .option('--ollama-model <model>', 'Set Ollama model (default: llama3.2)')
  .option('--show-sessions', 'List saved sessions')
  .option('--delete-session <name>', 'Delete a saved session')
  .action(async (options: any) => {
    await manageConfig(options);
  });

// Report command
program
  .command('report')
  .description('View or regenerate reports')
  .option('-f, --format <format>', 'Report format (html, json, console)', 'console')
  .option('-i, --input <file>', 'Input JSON report file')
  .option('--open', 'Open HTML report in browser')
  .action(async (options: any) => {
    await viewReport(options);
  });

// Analyze codebase command - NEW
program
  .command('analyze <path>')
  .description('Analyze codebase and generate tests from source code')
  .option('--ai <provider>', 'AI provider (claude, openai, gemini, or ollama)', 'claude')
  .option('-o, --output <dir>', 'Output directory for generated tests', './generated-tests')
  .option('--framework <framework>', 'Test framework (jest, vitest, playwright, mocha)', 'vitest')
  .option('--dry-run', 'Analyze only, do not generate test files')
  .option('-v, --verbose', 'Verbose output')
  .action(async (path: string, options: any) => {
    await analyzeCodebase(path, options);
  });

// Check Ollama status
program
  .command('ollama-status')
  .description('Check Ollama connection and available models')
  .action(async () => {
    await checkOllamaStatus();
  });

async function runTests(url: string, options: any): Promise<void> {
  logger.banner('AUTOTEST', 'AI-Powered Web Testing');

  if (options.verbose) {
    logger.setVerbose(true);
  }

  // Build config
  const config: Config = getConfig({
    url,
    depth: parseInt(options.depth),
    aiProvider: options.ai as AIProvider,
    sections: options.sections.split(',').map((s: string) => s.trim()),
    timeout: parseInt(options.timeout),
    headless: options.headless,
    screenshotOnFailure: true,
    outputDir: options.output,
    auth: {}
  });

  // Handle authentication
  if (options.session) {
    const session = loadSession(options.session);
    if (session) {
      config.auth = { cookies: session.cookies };
      logger.info(`Using saved session: ${options.session}`);
    } else {
      logger.warn(`Session "${options.session}" not found`);
    }
  } else if (options.authCookie) {
    config.auth = { cookies: options.authCookie };
  } else if (options.loginUrl && options.username && options.password) {
    const authManager = new AuthManager();
    try {
      const cookies = await authManager.login({
        loginUrl: options.loginUrl,
        username: options.username,
        password: options.password
      });
      config.auth = { cookies };
    } catch (error) {
      logger.error(`Login failed: ${error}`);
    } finally {
      await authManager.close();
    }
  }

  // Ensure output directory exists
  await mkdir(config.outputDir, { recursive: true });

  // Phase 1: Crawl
  const crawlSpinner = ora('Crawling website...').start();
  const crawler = new Crawler(config);

  let crawlResult;
  try {
    crawlResult = await crawler.crawl();
    crawlSpinner.succeed(`Crawled ${crawlResult.totalPages} pages, found ${crawlResult.totalElements} elements`);
  } catch (error) {
    crawlSpinner.fail(`Crawl failed: ${error}`);
    await crawler.close();
    return;
  }

  // Phase 2: Generate tests
  const genSpinner = ora('Generating tests...').start();
  const testGenerator = new TestGenerator(config);

  let testCases;
  try {
    testCases = await testGenerator.generateTests(crawlResult.pages);
    genSpinner.succeed(`Generated ${testCases.length} test cases`);
  } catch (error) {
    genSpinner.fail(`Test generation failed: ${error}`);
    await crawler.close();
    return;
  }

  // Phase 3: Execute tests
  logger.divider();
  logger.section('Executing Tests');

  const executor = new TestExecutor(config);
  let results: TestResult[];

  try {
    results = await executor.executeTests(testCases);
  } finally {
    await executor.close();
    await crawler.close();
  }

  // Build report
  const report = buildReport(url, config, results);

  // Generate reports
  const formats = options.format.split(',').map((f: string) => f.trim());

  if (formats.includes('console')) {
    const consoleReporter = new ConsoleReporter();
    consoleReporter.generateReport(report);
  }

  if (formats.includes('json')) {
    const jsonReporter = new JsonReporter();
    await jsonReporter.generateReport(report, config.outputDir);
  }

  if (formats.includes('html')) {
    const htmlReporter = new HtmlReporter();
    const htmlPath = await htmlReporter.generateReport(report, config.outputDir);

    if (options.open) {
      try {
        const openCmd = process.platform === 'win32' ? 'start' :
                       process.platform === 'darwin' ? 'open' : 'xdg-open';
        await execAsync(`${openCmd} "${htmlPath}"`);
      } catch {
        logger.info(`Open report manually: ${htmlPath}`);
      }
    }
  }

  // Exit with appropriate code
  process.exit(report.failed > 0 ? 1 : 0);
}

// Helper function for interactive authentication
async function waitForUserInput(prompt: string): Promise<void> {
  const readline = await import('readline');
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  return new Promise((resolve) => {
    rl.question(prompt, () => {
      rl.close();
      resolve();
    });
  });
}

async function runApiTests(url: string, options: any): Promise<void> {
  logger.banner('AUTOTEST API', 'Backend API Testing');

  if (options.verbose) {
    logger.setVerbose(true);
  }

  // Force non-headless mode for interactive auth
  const isInteractiveAuth = options.interactiveAuth;
  const headlessMode = isInteractiveAuth ? false : options.headless;

  const config: Config = getConfig({
    url,
    depth: 0,
    aiProvider: 'claude',
    sections: [],
    timeout: parseInt(options.timeout || '30000'),
    headless: headlessMode,
    screenshotOnFailure: false,
    outputDir: options.output || './autotest-results',
    auth: {}
  });

  // Handle authentication (same as runTests)
  if (options.session) {
    const session = loadSession(options.session);
    if (session) {
      config.auth = { cookies: session.cookies };
      logger.info(`Using saved session: ${options.session}`);
    }
  } else if (options.loginUrl && options.username && options.password) {
    const authManager = new AuthManager();
    try {
      const cookies = await authManager.login({
        loginUrl: options.loginUrl,
        username: options.username,
        password: options.password
      });
      config.auth = { cookies };
    } catch (error) {
      logger.error(`Login failed: ${error}`);
    } finally {
      await authManager.close();
    }
  }

  await mkdir(config.outputDir, { recursive: true });

  // Initialize crawler with network interceptor
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: config.headless });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 }
  });

  // Apply auth cookies if present
  if (config.auth?.cookies) {
    try {
      const cookies = JSON.parse(config.auth.cookies);
      await context.addCookies(cookies);
    } catch {
      logger.warn('Failed to apply auth cookies');
    }
  }

  const page = await context.newPage();

  // Handle interactive authentication (OAuth, Cloudflare, Google, etc.)
  if (isInteractiveAuth) {
    logger.divider();
    logger.info('🔐 INTERACTIVE AUTHENTICATION MODE');
    logger.info('A browser window will open. Please complete the login process manually.');
    logger.info('This includes any OAuth, SSO, Cloudflare Access, or Google logins.');
    logger.divider();

    // Navigate to the target URL (which may redirect to auth pages)
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.timeout });

    logger.warn('Complete the login in the browser window...');
    logger.info(`Target URL: ${url}`);

    await waitForUserInput('\n>>> Press ENTER after you have logged in and reached the target page... ');

    // Give it a moment to settle after user confirms
    await page.waitForTimeout(2000);

    logger.success('Authentication complete! Continuing with API capture...');
    logger.divider();
  }

  // Setup network interceptor
  const interceptor = new NetworkInterceptor(url);
  await interceptor.attach(page);

  logger.info('Navigating to page and capturing API calls...');

  try {
    // If interactive auth was used, we may already be on the page, but refresh to capture API calls
    if (isInteractiveAuth) {
      // Refresh to capture API calls with interceptor now attached
      await page.reload({ waitUntil: 'networkidle', timeout: config.timeout });
    } else {
      // Navigate and interact with the page to trigger API calls
      await page.goto(url, { waitUntil: 'networkidle', timeout: config.timeout });
    }

    // Wait a bit more for any lazy-loaded API calls
    await page.waitForTimeout(3000);

    // Scroll to trigger more API calls
    await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
    });
    await page.waitForTimeout(2000);

    const endpoints = interceptor.getEndpoints();
    const summary = interceptor.getSummary();

    logger.success(`Captured ${summary.total} API endpoints`);

    if (summary.total === 0) {
      logger.warn('No API calls were captured. The page may not make any API requests.');
      await browser.close();
      return;
    }

    // Show summary by method
    logger.section('API Endpoints by Method');
    for (const [method, count] of Object.entries(summary.byMethod)) {
      logger.stats(method, count.toString());
    }

    // Generate API tests
    logger.divider();
    const apiTestGenerator = new ApiTestGenerator();
    const apiTestCases = apiTestGenerator.generateTests(endpoints);

    // Execute API tests
    logger.section('Executing API Tests');
    const apiExecutor = new ApiTestExecutor(config);
    const apiResults = await apiExecutor.executeTests(apiTestCases);

    // Generate report
    const passed = apiResults.filter(r => r.status === 'passed').length;
    const failed = apiResults.filter(r => r.status === 'failed').length;

    logger.divider();
    logger.section('API Test Results');
    logger.stats('Total', apiResults.length.toString());
    logger.stats('Passed', passed.toString(), 'green');
    logger.stats('Failed', failed.toString(), failed > 0 ? 'red' : 'green');
    logger.stats('Pass Rate', `${((passed / apiResults.length) * 100).toFixed(1)}%`);

    // Save results
    const { writeFile } = await import('fs/promises');
    const reportPath = join(config.outputDir, `api-report_${Date.now()}.json`);
    await writeFile(reportPath, JSON.stringify({
      url,
      timestamp: new Date(),
      endpoints,
      results: apiResults,
      summary: {
        total: apiResults.length,
        passed,
        failed,
        passRate: (passed / apiResults.length) * 100
      }
    }, null, 2));

    logger.success(`API report saved: ${reportPath}`);

  } catch (error) {
    logger.error(`API testing failed: ${error}`);
  } finally {
    await browser.close();
  }
}

async function crawlOnly(url: string, options: any): Promise<void> {
  logger.banner('AUTOTEST CRAWLER', 'Element Discovery');

  if (options.verbose) {
    logger.setVerbose(true);
  }

  const config: Config = getConfig({
    url,
    depth: parseInt(options.depth),
    aiProvider: 'claude',
    sections: [],
    timeout: 30000,
    headless: true,
    screenshotOnFailure: false,
    outputDir: './autotest-results'
  });

  const spinner = ora('Crawling website...').start();
  const crawler = new Crawler(config);

  try {
    const result = await crawler.crawl();
    spinner.succeed(`Crawl complete!`);

    // Save analysis
    const { writeFile } = await import('fs/promises');
    await writeFile(options.output, JSON.stringify(result, null, 2));

    logger.success(`Analysis saved to: ${options.output}`);
    logger.info(`Pages: ${result.totalPages}`);
    logger.info(`Elements: ${result.totalElements}`);

    // Show breakdown
    for (const page of result.pages) {
      logger.section(page.title || page.url);
      logger.stats('Buttons', page.elements.filter(e => e.type === 'button').length);
      logger.stats('Inputs', page.elements.filter(e => e.type === 'input').length);
      logger.stats('Links', page.links.length);
      logger.stats('Forms', page.forms.length);
    }
  } catch (error) {
    spinner.fail(`Crawl failed: ${error}`);
  } finally {
    await crawler.close();
  }
}

async function loginAndSave(url: string, options: any): Promise<void> {
  logger.banner('AUTOTEST LOGIN', 'Session Setup');

  // Interactive OAuth/SSO login
  if (options.interactiveAuth) {
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ headless: false });
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 }
    });

    const page = await context.newPage();

    logger.divider();
    logger.info('🔐 INTERACTIVE LOGIN');
    logger.info('');
    logger.info('A browser window will open.');
    logger.info('Complete your login (Google, SSO, etc.).');
    logger.info('');
    logger.divider();

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });

    logger.warn('Complete the login in the browser window...');
    logger.info(`Target URL: ${url}`);
    logger.info('');

    await waitForUserInput('>>> Press ENTER after you have logged in... ');

    // Give it a moment to settle
    await page.waitForTimeout(1000);

    // Save the session
    const cookies = await context.cookies();
    const sessionName = options.saveSession || 'default';

    const { storeSession } = await import('./auth/session-store.js');
    storeSession(sessionName, JSON.stringify(cookies));

    logger.divider();
    logger.success(`Session saved as "${sessionName}"`);
    logger.info('');
    logger.info('Now you can use this session:');
    logger.info(`  autotest record <url> --session ${sessionName} --save my-flow`);
    logger.info(`  autotest replay my-flow --session ${sessionName}`);
    logger.info(`  autotest api <url> --session ${sessionName}`);

    await browser.close();
    return;
  }

  // Traditional username/password login
  const authManager = new AuthManager();

  try {
    const cookies = await authManager.login({
      loginUrl: url,
      username: options.username,
      password: options.password,
      sessionName: options.saveSession
    });

    if (options.saveSession) {
      logger.success(`Session saved as "${options.saveSession}"`);
      logger.info(`Use with: autotest run <url> --session ${options.saveSession}`);
    } else {
      logger.info('Cookies obtained. Use --save-session to persist.');
    }
  } catch (error) {
    logger.error(`Login failed: ${error}`);
  } finally {
    await authManager.close();
  }
}

async function manageConfig(options: any): Promise<void> {
  if (options.setKey) {
    const provider = options.setKey as AIProvider;
    const readline = await import('readline');
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });

    rl.question(`Enter ${provider} API key: `, (key: string) => {
      setApiKey(provider, key.trim());
      logger.success(`${provider} API key saved`);
      rl.close();
    });
    return;
  }

  if (options.ollamaUrl) {
    setOllamaConfig({ baseUrl: options.ollamaUrl });
    logger.success(`Ollama URL set to: ${options.ollamaUrl}`);
    return;
  }

  if (options.ollamaModel) {
    setOllamaConfig({ model: options.ollamaModel });
    logger.success(`Ollama model set to: ${options.ollamaModel}`);
    return;
  }

  if (options.showSessions) {
    const sessions = listSessions();
    if (sessions.length === 0) {
      logger.info('No saved sessions');
    } else {
      logger.section('Saved Sessions');
      sessions.forEach(s => logger.info(`  - ${s}`));
    }
    return;
  }

  if (options.deleteSession) {
    removeSession(options.deleteSession);
    return;
  }

  // Show current config
  logger.section('Current Configuration');
  const claudeKey = getApiKey('claude');
  const openaiKey = getApiKey('openai');
  const geminiKey = getApiKey('gemini');
  const ollamaConfig = getOllamaConfig();

  logger.stats('Claude API Key', claudeKey ? '✓ Set' : '✗ Not set', claudeKey ? 'green' : 'red');
  logger.stats('OpenAI API Key', openaiKey ? '✓ Set' : '✗ Not set', openaiKey ? 'green' : 'red');
  logger.stats('Gemini API Key', geminiKey ? '✓ Set' : '✗ Not set', geminiKey ? 'green' : 'red');

  logger.divider();
  logger.section('Ollama Configuration');
  logger.stats('Ollama URL', ollamaConfig.baseUrl);
  logger.stats('Ollama Model', ollamaConfig.model);

  const sessions = listSessions();
  logger.stats('Saved Sessions', sessions.length.toString());
}

async function viewReport(options: any): Promise<void> {
  if (!options.input) {
    logger.error('Please specify input file with --input <file>');
    return;
  }

  const jsonReporter = new JsonReporter();
  const report = await jsonReporter.loadReport(options.input);

  if (!report) {
    logger.error('Failed to load report');
    return;
  }

  if (options.format === 'console') {
    console.log(JSON.stringify(report, null, 2));
  } else {
    logger.info(`Report loaded from: ${options.input}`);
  }
}

// ============================================
// Record & Replay Functions
// ============================================

async function recordFlow(url: string, options: any): Promise<void> {
  logger.banner('AUTOTEST RECORD', 'Action Recording');

  if (options.verbose) {
    logger.setVerbose(true);
  }

  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 }
  });

  let hasSession = false;

  // Load saved session if provided
  if (options.session) {
    const session = loadSession(options.session);
    if (session) {
      try {
        const cookies = JSON.parse(session.cookies);
        await context.addCookies(cookies);
        logger.success(`Session loaded: ${options.session}`);
        hasSession = true;
      } catch (e) {
        logger.warn('Failed to load session, will need to login first');
      }
    } else {
      logger.warn(`Session "${options.session}" not found`);
      logger.info('Run: autotest login <url> --interactive-auth --save-session <name>');
    }
  }

  const page = await context.newPage();

  // Setup network interceptor
  const interceptor = new NetworkInterceptor(url);
  await interceptor.attach(page);

  // Navigate to the URL
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: parseInt(options.timeout) });

  // If no session and interactive auth requested - let user login first
  if (!hasSession && options.interactiveAuth) {
    logger.divider();
    logger.info('📋 STEP 1: LOGIN');
    logger.info('');
    logger.info('Complete your login in the browser window.');
    logger.info('(Google, SSO, or any other authentication)');
    logger.divider();

    await waitForUserInput('>>> Press ENTER after you have logged in... ');

    await page.waitForTimeout(1000);

    // Save session if requested
    if (options.saveSession) {
      const cookies = await context.cookies();
      const { storeSession } = await import('./auth/session-store.js');
      storeSession(options.saveSession, JSON.stringify(cookies));
      logger.success(`Session saved as "${options.saveSession}"`);
    }
  }

  // Now wait for user to position themselves before recording
  logger.divider();
  logger.info('📋 STEP 2: GET READY');
  logger.info('');
  logger.info('Navigate to the page where you want to start recording.');
  logger.info('Recording will begin when you press ENTER.');
  logger.divider();

  await waitForUserInput('>>> Press ENTER to START recording... ');

  // Create recorder and start
  const recorder = new ActionRecorder(page, context, interceptor, url, options.output);
  await recorder.startRecording();

  logger.divider();
  logger.info('🔴 RECORDING...');
  logger.info('');
  logger.info('Perform your actions now:');
  logger.info('  • Click buttons');
  logger.info('  • Fill forms');
  logger.info('  • Navigate pages');
  logger.info('  • Drag elements');
  logger.info('');
  logger.info('Your actions will appear below:');
  logger.divider();

  // Wait for user to finish
  await waitForUserInput('\n>>> Press ENTER to STOP recording... ');

  // Stop and save
  const flow = await recorder.stopRecording(options.save);

  logger.divider();
  logger.success(`✓ Flow "${flow.name}" saved!`);
  logger.info('');
  logger.stats('Actions recorded', flow.totalActions.toString());
  logger.info('');
  logger.info('To replay this flow:');
  if (options.session || options.saveSession) {
    const sessionName = options.session || options.saveSession;
    logger.info(`  autotest replay ${flow.name} --session ${sessionName}`);
  } else {
    logger.info(`  autotest replay ${flow.name} --session <your-session>`);
  }

  await browser.close();
}

async function replayFlows(flowNames: string[], options: any): Promise<void> {
  logger.banner('AUTOTEST REPLAY', 'Flow Replay');

  if (options.verbose) {
    logger.setVerbose(true);
  }

  // Check if --all flag or specific flows
  let flows: string[] = flowNames;
  if (flowNames.includes('--all')) {
    const allFlows = await listFlows(options.flowDir);
    flows = allFlows.map(f => f.name);
    if (flows.length === 0) {
      logger.warn('No flows found to replay');
      return;
    }
    logger.info(`Found ${flows.length} flows to replay`);
  }

  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: false }); // Visible for debugging
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 }
  });

  // Load saved session if provided
  if (options.session) {
    const session = loadSession(options.session);
    if (session) {
      try {
        const cookies = JSON.parse(session.cookies);
        await context.addCookies(cookies);
        logger.success(`Using saved session: ${options.session}`);
      } catch (e) {
        logger.warn('Failed to load session cookies');
      }
    }
  }

  const page = await context.newPage();

  // Handle interactive authentication if needed (only if no session)
  if (options.interactiveAuth && !options.session) {
    // Load first flow to get URL
    const firstFlow = await loadFlow(flows[0], options.flowDir);
    if (!firstFlow) {
      logger.error(`Flow "${flows[0]}" not found`);
      await browser.close();
      return;
    }

    logger.divider();
    logger.info('🔐 INTERACTIVE AUTHENTICATION MODE');
    logger.info('A browser window will open. Please complete the login process manually.');
    logger.divider();

    await page.goto(firstFlow.url, { waitUntil: 'domcontentloaded', timeout: parseInt(options.timeout) });

    logger.warn('Complete the login in the browser window...');
    await waitForUserInput('\n>>> Press ENTER after you have logged in... ');

    await page.waitForTimeout(2000);
    logger.success('Authentication complete!');
    logger.divider();
  }

  // Setup interceptor
  const firstFlow = await loadFlow(flows[0], options.flowDir);
  const interceptor = new NetworkInterceptor(firstFlow?.url || '');
  await interceptor.attach(page);

  // Create replayer
  const replayer = new ActionReplayer(page, context, interceptor, options.output);

  // Replay each flow
  const results = [];
  for (const flowName of flows) {
    try {
      const result = await replayer.replay(flowName, options.flowDir);
      results.push(result);
    } catch (error) {
      logger.error(`Failed to replay "${flowName}": ${error}`);
    }
  }

  // Summary
  logger.divider();
  logger.section('Replay Summary');
  const passed = results.filter(r => r.status === 'passed').length;
  const failed = results.filter(r => r.status === 'failed').length;
  const partial = results.filter(r => r.status === 'partial').length;

  logger.stats('Total Flows', results.length.toString());
  logger.stats('Passed', passed.toString(), 'green');
  logger.stats('Partial', partial.toString(), partial > 0 ? 'yellow' : 'green');
  logger.stats('Failed', failed.toString(), failed > 0 ? 'red' : 'green');

  await browser.close();

  // Exit with appropriate code
  process.exit(failed > 0 ? 1 : 0);
}

async function manageFlows(options: any): Promise<void> {
  if (options.delete) {
    // Delete a flow
    const { unlink } = await import('fs/promises');
    const { join } = await import('path');
    try {
      await unlink(join(options.flowDir, `${options.delete}.json`));
      logger.success(`Flow "${options.delete}" deleted`);
    } catch (e) {
      logger.error(`Could not delete flow "${options.delete}"`);
    }
    return;
  }

  // List all flows
  const flows = await listFlows(options.flowDir);

  if (flows.length === 0) {
    logger.info('No saved flows found.');
    logger.info(`\nTo record a new flow, run:`);
    logger.info(`  autotest record <url> --interactive-auth --save my-flow`);
    return;
  }

  logger.banner('SAVED FLOWS', `${flows.length} flows`);
  logger.divider();

  for (const flow of flows) {
    const date = new Date(flow.createdAt).toLocaleDateString();
    logger.info(`📁 ${flow.name}`);
    logger.info(`   URL: ${flow.url}`);
    logger.info(`   Actions: ${flow.totalActions}`);
    logger.info(`   Created: ${date}`);
    if (flow.tags && flow.tags.length > 0) {
      logger.info(`   Tags: ${flow.tags.join(', ')}`);
    }
    logger.info('');
  }

  logger.divider();
  logger.info('Commands:');
  logger.info('  autotest replay <flow-name>      Replay a single flow');
  logger.info('  autotest replay flow1 flow2      Replay multiple flows');
  logger.info('  autotest flows --delete <name>   Delete a flow');
}

function buildReport(url: string, config: Config, results: TestResult[]): TestReport {
  const passed = results.filter(r => r.status === 'passed').length;
  const failed = results.filter(r => r.status === 'failed').length;
  const skipped = results.filter(r => r.status === 'skipped').length;
  const duration = results.reduce((sum, r) => sum + r.duration, 0);

  // Group by category
  const categories = new Map<string, TestResult[]>();
  for (const result of results) {
    const cat = result.testCase.category;
    if (!categories.has(cat)) {
      categories.set(cat, []);
    }
    categories.get(cat)!.push(result);
  }

  const sections: SectionReport[] = Array.from(categories.entries()).map(([name, catResults]) => ({
    name: name.charAt(0).toUpperCase() + name.slice(1).replace('-', ' '),
    category: name as any,
    total: catResults.length,
    passed: catResults.filter(r => r.status === 'passed').length,
    failed: catResults.filter(r => r.status === 'failed').length,
    results: catResults
  }));

  return {
    url,
    timestamp: new Date(),
    duration,
    totalTests: results.length,
    passed,
    failed,
    skipped,
    passRate: results.length > 0 ? (passed / results.length) * 100 : 0,
    sections,
    results,
    config
  };
}

// ============================================
// Codebase Analysis Functions
// ============================================

async function analyzeCodebase(path: string, options: any): Promise<void> {
  logger.banner('AUTOTEST ANALYZE', 'AI-Powered Code Test Generation');

  if (options.verbose) {
    logger.setVerbose(true);
  }

  const sourcePath = join(process.cwd(), path);

  // If using Ollama, check connection first
  if (options.ai === 'ollama') {
    const ollamaOk = await checkOllamaConnection();
    if (!ollamaOk) {
      return;
    }
  }

  if (options.dryRun) {
    // Just analyze, don't generate tests
    logger.info('Running in dry-run mode (analysis only)');

    const analyzer = new CodebaseAnalyzer(sourcePath);
    const analyses = await analyzer.analyze();

    logger.divider();
    logger.section('Codebase Analysis');

    const summary = analyzer.buildSummary(analyses);
    console.log(summary);

    logger.divider();
    logger.stats('Total Files', analyses.length.toString());
    logger.stats('Components', analyses.filter(a => a.type === 'component').length.toString());
    logger.stats('API Routes', analyses.filter(a => a.type === 'api').length.toString());
    logger.stats('Utilities', analyses.filter(a => a.type === 'utility').length.toString());

    return;
  }

  // Generate tests
  const spinner = ora('Generating tests from codebase...').start();

  try {
    const generator = new CodeTestGenerator({
      sourcePath,
      outputPath: options.output,
      aiProvider: options.ai,
      framework: options.framework
    });

    const tests = await generator.generate();

    spinner.succeed(`Generated ${tests.length} test files`);

    logger.divider();
    logger.section('Generated Tests');

    let totalTests = 0;
    for (const test of tests) {
      logger.info(`  ${test.testFilePath} (${test.testsCount} tests)`);
      totalTests += test.testsCount;
    }

    logger.divider();
    logger.stats('Test Files', tests.length.toString());
    logger.stats('Total Tests', totalTests.toString());
    logger.stats('Output Dir', options.output);

    logger.success(`\nTests generated! Run them with:`);
    logger.info(`  npx ${options.framework} ${options.output}`);

  } catch (error) {
    spinner.fail(`Test generation failed: ${error}`);
  }
}

async function checkOllamaStatus(): Promise<void> {
  logger.banner('OLLAMA STATUS', 'Local LLM Check');

  const config = getOllamaConfig();
  logger.info(`Configured URL: ${config.baseUrl}`);
  logger.info(`Configured Model: ${config.model}`);
  logger.divider();

  await checkOllamaConnection();
}

async function checkOllamaConnection(): Promise<boolean> {
  const provider = new OllamaProvider();
  const health = await provider.checkHealth();

  if (health.ok) {
    logger.success('Ollama is running and model is available');
    return true;
  } else {
    logger.error(health.error || 'Unknown error');
    logger.divider();
    logger.info('Troubleshooting:');
    logger.info('  1. Start Ollama: ollama serve');
    logger.info('  2. Pull a model: ollama pull llama3.2');
    logger.info('  3. Set custom URL: autotest config --ollama-url http://localhost:11434');
    logger.info('  4. Set model: autotest config --ollama-model llama3.2');
    return false;
  }
}

program.parse();

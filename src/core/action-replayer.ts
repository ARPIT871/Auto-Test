import { Page, BrowserContext } from 'playwright';
import { mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import {
  RecordedFlow,
  RecordedAction,
  ReplayResult,
  ReplayActionResult,
  ApiEndpoint
} from '../types/index.js';
import { NetworkInterceptor } from '../api/network-interceptor.js';
// Using direct Playwright screenshot instead of utility for custom paths
import { logger } from '../utils/logger.js';
import { loadFlow } from './action-recorder.js';

export class ActionReplayer {
  private page: Page;
  private context: BrowserContext;
  private interceptor: NetworkInterceptor;
  private outputDir: string;
  private screenshotDir: string;

  constructor(
    page: Page,
    context: BrowserContext,
    interceptor: NetworkInterceptor,
    outputDir: string = './autotest-results'
  ) {
    this.page = page;
    this.context = context;
    this.interceptor = interceptor;
    this.outputDir = outputDir;
    this.screenshotDir = join(outputDir, 'replay-screenshots');
  }

  async replay(flowName: string, flowDir: string = './test-flows'): Promise<ReplayResult> {
    const flow = await loadFlow(flowName, flowDir);

    if (!flow) {
      throw new Error(`Flow "${flowName}" not found in ${flowDir}`);
    }

    return this.replayFlow(flow);
  }

  async replayFlow(flow: RecordedFlow): Promise<ReplayResult> {
    logger.banner('REPLAY', flow.name);
    logger.info(`URL: ${flow.url}`);
    logger.info(`Actions: ${flow.totalActions}`);
    logger.divider();

    // Ensure directories exist
    await mkdir(this.outputDir, { recursive: true });
    await mkdir(this.screenshotDir, { recursive: true });

    const startTime = new Date();
    const actionResults: ReplayActionResult[] = [];
    let completedActions = 0;
    let failedActions = 0;

    // Reset network interceptor for fresh capture
    this.interceptor.resetCapture();

    for (let i = 0; i < flow.actions.length; i++) {
      const action = flow.actions[i];
      logger.info(`[${i + 1}/${flow.actions.length}] ${this.getActionDescription(action)}`);

      try {
        const result = await this.replayAction(action, i);
        actionResults.push(result);

        if (result.status === 'passed') {
          completedActions++;
          logger.success(`  ✓ Action completed`);
        } else {
          failedActions++;
          logger.error(`  ✗ Action failed: ${result.error}`);
        }

        // Log API comparison if available
        if (result.apiComparison) {
          if (result.apiComparison.matches) {
            logger.debug(`  API calls match expected (${result.apiComparison.actual.length} calls)`);
          } else {
            logger.warn(`  API calls differ from recording`);
            result.apiComparison.differences?.forEach(diff => {
              logger.warn(`    - ${diff}`);
            });
          }
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        failedActions++;

        actionResults.push({
          action,
          status: 'failed',
          duration: 0,
          error: errorMessage,
          screenshots: {}
        });

        logger.error(`  ✗ Action failed: ${errorMessage}`);

        // Continue to next action unless it's a critical failure
        if (errorMessage.includes('page crashed') || errorMessage.includes('browser')) {
          logger.error('Critical failure - stopping replay');
          break;
        }
      }
    }

    const endTime = new Date();
    const duration = endTime.getTime() - startTime.getTime();

    const result: ReplayResult = {
      flowId: flow.id,
      flowName: flow.name,
      status: failedActions === 0 ? 'passed' : completedActions === 0 ? 'failed' : 'partial',
      startTime,
      endTime,
      duration,
      totalActions: flow.actions.length,
      completedActions,
      failedActions,
      actionResults
    };

    // Print summary
    logger.divider();
    logger.section('Replay Summary');
    logger.stats('Total Actions', flow.actions.length.toString());
    logger.stats('Completed', completedActions.toString(), 'green');
    logger.stats('Failed', failedActions.toString(), failedActions > 0 ? 'red' : 'green');
    logger.stats('Duration', `${(duration / 1000).toFixed(2)}s`);
    logger.stats('Status', result.status.toUpperCase(), result.status === 'passed' ? 'green' : 'red');

    // Save result
    const resultPath = join(this.outputDir, `replay_${flow.name}_${Date.now()}.json`);
    await writeFile(resultPath, JSON.stringify(result, null, 2));
    logger.success(`Result saved: ${resultPath}`);

    return result;
  }

  private async replayAction(action: RecordedAction, index: number): Promise<ReplayActionResult> {
    const startTime = Date.now();
    let error: string | undefined;
    let actualScreenshot: string | undefined;

    // Start capturing API calls for this action
    this.interceptor.startCapture(action.id);

    try {
      switch (action.type) {
        case 'click':
          await this.replayClick(action);
          break;

        case 'input':
          await this.replayInput(action);
          break;

        case 'select':
          await this.replaySelect(action);
          break;

        case 'drag':
          await this.replayDrag(action);
          break;

        case 'scroll':
          await this.replayScroll(action);
          break;

        case 'navigation':
          await this.replayNavigation(action);
          break;

        default:
          logger.warn(`  Unknown action type: ${action.type}`);
      }

      // Wait for network to settle
      await this.page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});

      // Capture screenshot after action
      try {
        const screenshotPath = join(this.screenshotDir, `replay_${index}_${action.id}.png`);
        await this.page.screenshot({ path: screenshotPath, fullPage: false });
        actualScreenshot = screenshotPath;
      } catch (e) {
        // Screenshot may fail, continue
      }

    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }

    // Stop capturing and get API calls
    const actualApiCalls = this.interceptor.stopCapture(action.id);

    // Compare API calls with recorded
    const apiComparison = this.compareApiCalls(action.apiCalls, actualApiCalls);

    const duration = Date.now() - startTime;

    return {
      action,
      status: error ? 'failed' : 'passed',
      duration,
      error,
      screenshots: {
        expected: action.screenshots.after,
        actual: actualScreenshot
      },
      apiComparison
    };
  }

  private async replayClick(action: RecordedAction): Promise<void> {
    const selector = action.selector;

    // Try multiple selector strategies
    const selectors = this.generateSelectorVariants(action);

    for (const sel of selectors) {
      try {
        await this.page.waitForSelector(sel, { timeout: 5000, state: 'visible' });
        await this.page.click(sel);
        return;
      } catch (e) {
        // Try next selector
      }
    }

    // If all selectors fail, throw error with details
    throw new Error(`Could not find element to click. Tried: ${selectors.join(', ')}`);
  }

  private async replayInput(action: RecordedAction): Promise<void> {
    const selectors = this.generateSelectorVariants(action);

    for (const sel of selectors) {
      try {
        await this.page.waitForSelector(sel, { timeout: 5000, state: 'visible' });

        // Clear existing value and type new value
        await this.page.fill(sel, action.value || '');
        return;
      } catch (e) {
        // Try next selector
      }
    }

    throw new Error(`Could not find input element. Tried: ${selectors.join(', ')}`);
  }

  private async replaySelect(action: RecordedAction): Promise<void> {
    const selectors = this.generateSelectorVariants(action);

    for (const sel of selectors) {
      try {
        await this.page.waitForSelector(sel, { timeout: 5000, state: 'visible' });
        await this.page.selectOption(sel, action.value || '');
        return;
      } catch (e) {
        // Try next selector
      }
    }

    throw new Error(`Could not find select element. Tried: ${selectors.join(', ')}`);
  }

  private async replayDrag(action: RecordedAction): Promise<void> {
    if (!action.dragStart || !action.dragEnd) {
      throw new Error('Drag action missing coordinates');
    }

    // Try using the selector first
    const selectors = this.generateSelectorVariants(action);

    for (const sel of selectors) {
      try {
        const element = await this.page.waitForSelector(sel, { timeout: 3000, state: 'visible' });
        if (element) {
          const box = await element.boundingBox();
          if (box) {
            // Start drag from element center
            const startX = box.x + box.width / 2;
            const startY = box.y + box.height / 2;

            // Calculate offset from original drag
            const offsetX = action.dragEnd.x - action.dragStart.x;
            const offsetY = action.dragEnd.y - action.dragStart.y;

            await this.page.mouse.move(startX, startY);
            await this.page.mouse.down();
            await this.page.mouse.move(startX + offsetX, startY + offsetY, { steps: 10 });
            await this.page.mouse.up();
            return;
          }
        }
      } catch (e) {
        // Try next selector
      }
    }

    // Fallback: use absolute coordinates
    await this.page.mouse.move(action.dragStart.x, action.dragStart.y);
    await this.page.mouse.down();
    await this.page.mouse.move(action.dragEnd.x, action.dragEnd.y, { steps: 10 });
    await this.page.mouse.up();
  }

  private async replayScroll(action: RecordedAction): Promise<void> {
    await this.page.evaluate(({ x, y }) => {
      window.scrollTo(x, y);
    }, { x: action.scrollX || 0, y: action.scrollY || 0 });
  }

  private async replayNavigation(action: RecordedAction): Promise<void> {
    if (action.url) {
      await this.page.goto(action.url, { waitUntil: 'domcontentloaded' });
    }
  }

  private generateSelectorVariants(action: RecordedAction): string[] {
    const selectors: string[] = [];
    const info = action.elementInfo;

    // Original selector first
    selectors.push(action.selector);

    // Try by data-testid
    if (info.id) {
      selectors.push(`[data-testid="${info.id}"]`);
      if (/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(info.id)) {
        selectors.push(`#${info.id}`);
      }
    }

    // Try by name
    if (info.name) {
      selectors.push(`[name="${info.name}"]`);
    }

    // Try by aria-label
    if (info.ariaLabel) {
      selectors.push(`[aria-label="${info.ariaLabel}"]`);
    }

    // Try by placeholder
    if (info.placeholder) {
      selectors.push(`[placeholder="${info.placeholder}"]`);
    }

    // Try by text content for buttons/links
    if (info.innerText && action.tagName) {
      const text = info.innerText.slice(0, 50).trim();
      if (text && !text.includes('\n')) {
        const tag = action.tagName.toLowerCase();
        if (tag === 'button' || tag === 'a') {
          selectors.push(`${tag}:has-text("${text}")`);
        }
      }
    }

    // Remove duplicates
    return [...new Set(selectors)];
  }

  private compareApiCalls(expected: ApiEndpoint[], actual: ApiEndpoint[]): {
    expected: ApiEndpoint[];
    actual: ApiEndpoint[];
    matches: boolean;
    differences?: string[];
  } {
    const differences: string[] = [];

    // Check if same number of calls
    if (expected.length !== actual.length) {
      differences.push(`Expected ${expected.length} API calls, got ${actual.length}`);
    }

    // Check if same endpoints were called
    const expectedPaths = expected.map(e => `${e.method} ${e.path}`).sort();
    const actualPaths = actual.map(e => `${e.method} ${e.path}`).sort();

    const missingCalls = expectedPaths.filter(p => !actualPaths.includes(p));
    const extraCalls = actualPaths.filter(p => !expectedPaths.includes(p));

    if (missingCalls.length > 0) {
      differences.push(`Missing calls: ${missingCalls.join(', ')}`);
    }
    if (extraCalls.length > 0) {
      differences.push(`Extra calls: ${extraCalls.join(', ')}`);
    }

    // Check response status codes
    for (const expectedCall of expected) {
      const actualCall = actual.find(a =>
        a.method === expectedCall.method && a.path === expectedCall.path
      );
      if (actualCall && actualCall.responseStatus !== expectedCall.responseStatus) {
        differences.push(
          `${expectedCall.method} ${expectedCall.path}: expected status ${expectedCall.responseStatus}, got ${actualCall.responseStatus}`
        );
      }
    }

    return {
      expected,
      actual,
      matches: differences.length === 0,
      differences: differences.length > 0 ? differences : undefined
    };
  }

  private getActionDescription(action: RecordedAction): string {
    switch (action.type) {
      case 'click':
        return `Click on ${action.tagName} "${action.text || action.selector}"`;
      case 'input':
        return `Type "${action.value?.slice(0, 20)}${(action.value?.length || 0) > 20 ? '...' : ''}" in ${action.tagName}`;
      case 'select':
        return `Select "${action.text}" in ${action.tagName}`;
      case 'drag':
        return `Drag from (${action.dragStart?.x}, ${action.dragStart?.y}) to (${action.dragEnd?.x}, ${action.dragEnd?.y})`;
      case 'scroll':
        return `Scroll to (${action.scrollX}, ${action.scrollY})`;
      case 'navigation':
        return `Navigate to ${action.url}`;
      default:
        return `${action.type} on ${action.selector}`;
    }
  }
}

// Helper to replay multiple flows
export async function replayMultipleFlows(
  page: Page,
  context: BrowserContext,
  interceptor: NetworkInterceptor,
  flowNames: string[],
  flowDir: string = './test-flows',
  outputDir: string = './autotest-results'
): Promise<ReplayResult[]> {
  const replayer = new ActionReplayer(page, context, interceptor, outputDir);
  const results: ReplayResult[] = [];

  for (const flowName of flowNames) {
    try {
      const result = await replayer.replay(flowName, flowDir);
      results.push(result);
    } catch (error) {
      logger.error(`Failed to replay flow "${flowName}": ${error}`);
    }
  }

  return results;
}

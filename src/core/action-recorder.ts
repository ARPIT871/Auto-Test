import { Page, BrowserContext } from 'playwright';
import { mkdir, writeFile, readdir } from 'fs/promises';
import { join } from 'path';
import { randomBytes } from 'crypto';
import { RecordedAction, RecordedFlow, ApiEndpoint } from '../types/index.js';

// Simple UUID generator
function generateId(): string {
  return randomBytes(16).toString('hex');
}
import { NetworkInterceptor } from '../api/network-interceptor.js';
import { logger } from '../utils/logger.js';

export class ActionRecorder {
  private page: Page;
  private context: BrowserContext;
  private recording: RecordedAction[] = [];
  private interceptor: NetworkInterceptor;
  private isRecording: boolean = false;
  private flowName: string;
  private flowUrl: string;
  private outputDir: string;
  private screenshotDir: string;
  private pendingApiCalls: Map<string, ApiEndpoint[]> = new Map();
  private lastActionTimestamp: number = 0;
  private navigationHandler: ((frame: any) => Promise<void>) | null = null;

  constructor(
    page: Page,
    context: BrowserContext,
    interceptor: NetworkInterceptor,
    flowUrl: string,
    outputDir: string = './test-flows'
  ) {
    this.page = page;
    this.context = context;
    this.interceptor = interceptor;
    this.flowUrl = flowUrl;
    this.outputDir = outputDir;
    this.screenshotDir = join(outputDir, 'screenshots');
    this.flowName = `flow_${Date.now()}`;
  }

  async startRecording(): Promise<void> {
    if (this.isRecording) {
      logger.warn('Recording is already in progress');
      return;
    }

    // Ensure directories exist
    await mkdir(this.outputDir, { recursive: true });
    await mkdir(this.screenshotDir, { recursive: true });

    this.isRecording = true;
    this.recording = [];
    this.lastActionTimestamp = Date.now();

    // Reset interceptor to only capture from now
    this.interceptor.resetCapture();

    logger.success('Recording started!');

    // Expose the recording function to the page
    try {
      await this.page.exposeFunction('__autotest_recordAction', async (action: any) => {
        await this.recordAction(action);
      });
    } catch (e) {
      // Function may already be exposed if page was reloaded
    }

    // Inject the recording script
    await this.injectRecordingScript();

    // Listen for navigation events
    this.navigationHandler = async (frame) => {
      if (frame === this.page.mainFrame() && this.isRecording) {
        const url = frame.url();
        if (url !== 'about:blank') {
          // Skip auth pages entirely
          const authDomains = ['google.com', 'accounts.google', 'cloudflareaccess.com',
                              'login.microsoftonline', 'github.com/login', 'auth0.com',
                              'okta.com', 'onelogin.com', 'sso.'];
          const isAuthPage = authDomains.some(domain => url.includes(domain));

          if (!isAuthPage) {
            await this.recordNavigation(url);
            try {
              await this.injectRecordingScript();
            } catch (e) {
              // Context may be destroyed during rapid navigation
            }
          }
        }
      }
    };
    this.page.on('framenavigated', this.navigationHandler);
  }

  private async injectRecordingScript(): Promise<void> {
    await this.page.evaluate(() => {
      // Prevent double injection
      if ((window as any).__autotest_injected) return;
      (window as any).__autotest_injected = true;

      // Helper to check if an ID is safe (not React/framework generated)
      function isSafeId(id: string): boolean {
        if (!id) return false;
        // Skip React-generated IDs (start with :r, contain random chars)
        if (id.startsWith(':r') || id.startsWith(':R')) return false;
        if (id.match(/^[a-f0-9]{8,}$/i)) return false; // Looks like a hash
        if (id.match(/^[:\-]?[rR]\d/)) return false; // React pattern
        if (id.includes('__') && id.match(/\d+/)) return false; // Framework pattern
        // Must start with letter, contain only safe chars
        return /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(id);
      }

      // Helper to generate a reliable selector for an element
      function getSelector(el: Element): string {
        // Priority 1: data-testid (most reliable for testing)
        const testId = el.getAttribute('data-testid');
        if (testId) return `[data-testid="${testId}"]`;

        // Priority 2: data-cy, data-test (common test attributes)
        const dataCy = el.getAttribute('data-cy');
        if (dataCy) return `[data-cy="${dataCy}"]`;
        const dataTest = el.getAttribute('data-test');
        if (dataTest) return `[data-test="${dataTest}"]`;

        // Priority 3: Safe ID (not framework-generated)
        const id = el.id;
        if (isSafeId(id)) {
          return `#${id}`;
        }

        // Priority 4: name attribute (for form elements)
        const name = el.getAttribute('name');
        if (name) {
          const tag = el.tagName.toLowerCase();
          return `${tag}[name="${name}"]`;
        }

        // Priority 5: type + placeholder for inputs
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
          const type = el.getAttribute('type') || 'text';
          const placeholder = el.getAttribute('placeholder');
          if (placeholder) {
            return `${el.tagName.toLowerCase()}[type="${type}"][placeholder="${placeholder}"]`;
          }
        }

        // Priority 6: aria-label (accessibility)
        const ariaLabel = el.getAttribute('aria-label');
        if (ariaLabel && ariaLabel.length < 50) {
          return `[aria-label="${ariaLabel}"]`;
        }

        // Priority 7: role + text for buttons/links
        const role = el.getAttribute('role');
        if (role === 'button' || role === 'link' || role === 'menuitem') {
          const text = (el.textContent || '').trim();
          if (text && text.length < 30 && !text.includes('\n')) {
            return `[role="${role}"]:has-text("${text}")`;
          }
        }

        // Priority 8: Tag + text for buttons and links
        if (el.tagName === 'BUTTON' || el.tagName === 'A') {
          const text = (el.textContent || '').trim();
          if (text && text.length < 40 && !text.includes('\n')) {
            return `${el.tagName.toLowerCase()}:has-text("${text}")`;
          }
        }

        // Priority 9: Unique class combination (avoid framework classes)
        const classList = Array.from(el.classList).filter(c => {
          // Skip framework/utility classes
          if (c.match(/^(css-|sc-|MuiButton|MuiInput|chakra-|ant-|tw-|_)/)) return false;
          if (c.match(/^[a-z]{1,3}-[a-f0-9]+$/i)) return false; // Hash classes
          if (c.length < 3 || c.length > 30) return false;
          return true;
        });

        if (classList.length > 0) {
          const className = classList[0];
          const matches = document.querySelectorAll(`.${className}`);
          if (matches.length === 1) {
            return `.${className}`;
          }
        }

        // Priority 10: Build path-based selector (last resort)
        const path: string[] = [];
        let current: Element | null = el;
        let depth = 0;

        while (current && current !== document.body && depth < 5) {
          let selector = current.tagName.toLowerCase();

          // Try to find a unique parent with safe ID
          if (isSafeId(current.id)) {
            selector = `#${current.id}`;
            path.unshift(selector);
            break;
          }

          // Add nth-of-type for ambiguous selectors
          const parent = current.parentElement;
          if (parent) {
            const siblings = Array.from(parent.children).filter(
              c => c.tagName === current!.tagName
            );
            if (siblings.length > 1) {
              const index = siblings.indexOf(current) + 1;
              selector += `:nth-of-type(${index})`;
            }
          }

          path.unshift(selector);
          current = parent;
          depth++;
        }

        return path.join(' > ');
      }

      // Get element info for debugging and fallback
      function getElementInfo(el: Element): any {
        return {
          id: el.id || undefined,
          className: el.className || undefined,
          name: el.getAttribute('name') || undefined,
          placeholder: el.getAttribute('placeholder') || undefined,
          ariaLabel: el.getAttribute('aria-label') || undefined,
          innerText: (el.textContent || '').trim().slice(0, 100) || undefined,
          tagName: el.tagName,
          type: el.getAttribute('type') || undefined,
          role: el.getAttribute('role') || undefined,
          dataTestId: el.getAttribute('data-testid') || undefined
        };
      }

      // Track mouse position for drag detection
      let mouseDownPos: { x: number; y: number } | null = null;
      let mouseDownTarget: Element | null = null;

      // Click handler
      document.addEventListener('mousedown', (e) => {
        mouseDownPos = { x: e.clientX, y: e.clientY };
        mouseDownTarget = e.target as Element;
      }, true);

      document.addEventListener('mouseup', async (e) => {
        const target = e.target as Element;
        if (!target || !mouseDownPos) return;

        // Skip if element is inside a script or style tag
        if (target.closest('script, style, noscript')) return;

        const mouseUpPos = { x: e.clientX, y: e.clientY };
        const distance = Math.sqrt(
          Math.pow(mouseUpPos.x - mouseDownPos.x, 2) +
          Math.pow(mouseUpPos.y - mouseDownPos.y, 2)
        );

        // If mouse moved significantly, it's a drag
        if (distance > 10) {
          await (window as any).__autotest_recordAction({
            type: 'drag',
            selector: getSelector(mouseDownTarget || target),
            tagName: (mouseDownTarget || target).tagName,
            text: ((mouseDownTarget || target).textContent || '').trim().slice(0, 50),
            elementInfo: getElementInfo(mouseDownTarget || target),
            dragStart: mouseDownPos,
            dragEnd: mouseUpPos,
            timestamp: Date.now()
          });
        } else {
          // It's a click - ignore UI chrome
          if (target.closest('[data-autotest-ignore]')) return;

          await (window as any).__autotest_recordAction({
            type: 'click',
            selector: getSelector(target),
            tagName: target.tagName,
            text: (target.textContent || '').trim().slice(0, 50),
            elementInfo: getElementInfo(target),
            timestamp: Date.now()
          });
        }

        mouseDownPos = null;
        mouseDownTarget = null;
      }, true);

      // Input handler (debounced)
      let inputTimeout: any = null;
      document.addEventListener('input', (e) => {
        const target = e.target as HTMLInputElement | HTMLTextAreaElement;
        if (!target) return;

        if (inputTimeout) clearTimeout(inputTimeout);

        inputTimeout = setTimeout(async () => {
          await (window as any).__autotest_recordAction({
            type: 'input',
            selector: getSelector(target),
            tagName: target.tagName,
            value: target.value,
            elementInfo: getElementInfo(target),
            timestamp: Date.now()
          });
        }, 500);
      }, true);

      // Select change handler
      document.addEventListener('change', async (e) => {
        const target = e.target as HTMLSelectElement;
        if (!target || target.tagName !== 'SELECT') return;

        await (window as any).__autotest_recordAction({
          type: 'select',
          selector: getSelector(target),
          tagName: target.tagName,
          value: target.value,
          text: target.options[target.selectedIndex]?.text,
          elementInfo: getElementInfo(target),
          timestamp: Date.now()
        });
      }, true);

      // Scroll handler (debounced, only significant scrolls)
      let scrollTimeout: any = null;
      let lastScrollY = window.scrollY;
      window.addEventListener('scroll', () => {
        if (scrollTimeout) clearTimeout(scrollTimeout);

        scrollTimeout = setTimeout(async () => {
          const scrollDiff = Math.abs(window.scrollY - lastScrollY);
          // Only record significant scrolls (> 200px)
          if (scrollDiff > 200) {
            await (window as any).__autotest_recordAction({
              type: 'scroll',
              selector: 'window',
              tagName: 'WINDOW',
              scrollX: window.scrollX,
              scrollY: window.scrollY,
              timestamp: Date.now()
            });
            lastScrollY = window.scrollY;
          }
        }, 500);
      }, true);

      console.error('[AutoTest] Recording script injected');
    });
  }

  private async recordAction(action: any): Promise<void> {
    if (!this.isRecording) return;

    const actionId = generateId();
    const timestamp = action.timestamp || Date.now();

    // Capture screenshot after small delay for UI to update
    await this.page.waitForTimeout(200);

    let afterScreenshot: string | undefined;
    try {
      const screenshotPath = join(this.screenshotDir, `${actionId}_after.png`);
      await this.page.screenshot({ path: screenshotPath, fullPage: false });
      afterScreenshot = screenshotPath;
    } catch (e) {
      // Screenshot may fail, continue anyway
    }

    // Get API calls since last action
    const apiCalls = this.interceptor.getRecentCalls(this.lastActionTimestamp);
    this.lastActionTimestamp = timestamp;

    const recordedAction: RecordedAction = {
      id: actionId,
      type: action.type,
      timestamp,
      selector: action.selector,
      tagName: action.tagName,
      text: action.text,
      value: action.value,
      dragStart: action.dragStart,
      dragEnd: action.dragEnd,
      scrollX: action.scrollX,
      scrollY: action.scrollY,
      screenshots: {
        after: afterScreenshot
      },
      apiCalls,
      elementInfo: action.elementInfo || {}
    };

    this.recording.push(recordedAction);

    // Log the action
    const actionDesc = this.getActionDescription(recordedAction);
    logger.info(`  [${this.recording.length}] ${actionDesc}`);

    if (apiCalls.length > 0) {
      logger.debug(`      → API: ${apiCalls.map(a => `${a.method} ${a.path}`).join(', ')}`);
    }
  }

  private async recordNavigation(url: string): Promise<void> {
    if (!this.isRecording) return;

    const actionId = generateId();
    const timestamp = Date.now();

    const recordedAction: RecordedAction = {
      id: actionId,
      type: 'navigation',
      timestamp,
      selector: '',
      tagName: 'NAVIGATION',
      url,
      screenshots: {},
      apiCalls: [],
      elementInfo: {}
    };

    this.recording.push(recordedAction);
    logger.info(`  [${this.recording.length}] Navigate to: ${url}`);
  }

  private getActionDescription(action: RecordedAction): string {
    const selector = action.selector.length > 40
      ? action.selector.slice(0, 40) + '...'
      : action.selector;

    switch (action.type) {
      case 'click':
        const clickTarget = action.text || selector;
        return `Click: ${action.tagName} "${clickTarget.slice(0, 30)}"`;
      case 'input':
        const inputVal = action.value || '';
        return `Type: "${inputVal.slice(0, 20)}${inputVal.length > 20 ? '...' : ''}"`;
      case 'select':
        return `Select: "${action.text}"`;
      case 'drag':
        return `Drag: (${action.dragStart?.x},${action.dragStart?.y}) → (${action.dragEnd?.x},${action.dragEnd?.y})`;
      case 'scroll':
        return `Scroll to: Y=${action.scrollY}`;
      case 'navigation':
        return `Navigate: ${action.url}`;
      default:
        return `${action.type}: ${selector}`;
    }
  }

  async stopRecording(name?: string): Promise<RecordedFlow> {
    this.isRecording = false;
    this.flowName = name || this.flowName;

    // Remove navigation handler
    if (this.navigationHandler) {
      this.page.off('framenavigated', this.navigationHandler);
    }

    const flow: RecordedFlow = {
      id: generateId(),
      name: this.flowName,
      url: this.flowUrl,
      createdAt: new Date(),
      updatedAt: new Date(),
      actions: this.recording,
      totalActions: this.recording.length,
      requiresAuth: true,
      authMethod: 'session',
      browserInfo: {
        viewport: this.page.viewportSize() || { width: 1920, height: 1080 },
        userAgent: await this.page.evaluate(() => navigator.userAgent)
      }
    };

    // Save the flow
    const flowPath = join(this.outputDir, `${this.flowName}.json`);
    await writeFile(flowPath, JSON.stringify(flow, null, 2));

    logger.success(`Recording saved: ${flowPath}`);
    logger.stats('Total actions', this.recording.length.toString());
    logger.stats('API calls captured', this.recording.reduce((sum, a) => sum + a.apiCalls.length, 0).toString());

    return flow;
  }

  getRecording(): RecordedAction[] {
    return this.recording;
  }

  isActive(): boolean {
    return this.isRecording;
  }
}

// Helper to list all saved flows
export async function listFlows(outputDir: string = './test-flows'): Promise<RecordedFlow[]> {
  try {
    const files = await readdir(outputDir);
    const flows: RecordedFlow[] = [];

    for (const file of files) {
      if (file.endsWith('.json') && !file.startsWith('.')) {
        try {
          const content = await import('fs/promises').then(fs =>
            fs.readFile(join(outputDir, file), 'utf-8')
          );
          const flow = JSON.parse(content) as RecordedFlow;
          flows.push(flow);
        } catch (e) {
          // Skip invalid files
        }
      }
    }

    return flows.sort((a, b) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  } catch (e) {
    return [];
  }
}

// Helper to load a specific flow
export async function loadFlow(name: string, outputDir: string = './test-flows'): Promise<RecordedFlow | null> {
  try {
    const flowPath = join(outputDir, `${name}.json`);
    const content = await import('fs/promises').then(fs => fs.readFile(flowPath, 'utf-8'));
    return JSON.parse(content) as RecordedFlow;
  } catch (e) {
    return null;
  }
}

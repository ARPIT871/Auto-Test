// Core Types for AutoTest

export type AIProvider = 'claude' | 'openai' | 'gemini' | 'ollama';

export type ReportFormat = 'html' | 'json' | 'console';

export type ElementType = 'button' | 'form' | 'input' | 'link' | 'toast' | 'modal' | 'select' | 'checkbox' | 'radio';

export type TestStatus = 'pending' | 'running' | 'passed' | 'failed' | 'skipped';

export type TestCategory = 'functionality' | 'ui' | 'toast' | 'navigation' | 'form-validation';

export interface Config {
  url: string;
  depth: number;
  aiProvider: AIProvider;
  sections: string[];
  timeout: number;
  headless: boolean;
  screenshotOnFailure: boolean;
  outputDir: string;
  auth?: AuthConfig;
}

export interface AuthConfig {
  loginUrl?: string;
  username?: string;
  password?: string;
  cookies?: string;
  sessionName?: string;
}

export interface DetectedElement {
  id: string;
  type: ElementType;
  selector: string;
  text: string;
  tagName: string;
  attributes: Record<string, string>;
  pageUrl: string;
  parentSection?: string;
  isVisible: boolean;
  isEnabled: boolean;
  boundingBox?: BoundingBox;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageAnalysis {
  url: string;
  title: string;
  elements: DetectedElement[];
  forms: FormInfo[];
  links: LinkInfo[];
  screenshot?: string;
  timestamp: Date;
}

export interface FormInfo {
  id: string;
  selector: string;
  action?: string;
  method?: string;
  inputs: InputInfo[];
}

export interface InputInfo {
  id: string;
  name: string;
  type: string;
  selector: string;
  required: boolean;
  placeholder?: string;
  pattern?: string;
  label?: string;
}

export interface LinkInfo {
  id: string;
  href: string;
  text: string;
  selector: string;
  isExternal: boolean;
}

export interface TestCase {
  id: string;
  name: string;
  description: string;
  category: TestCategory;
  element?: DetectedElement;
  steps: TestStep[];
  expectedResult: string;
  priority: number;
}

export interface TestStep {
  action: TestAction;
  selector?: string;
  value?: string;
  description: string;
}

export type TestAction =
  | 'navigate'
  | 'click'
  | 'fill'
  | 'select'
  | 'check'
  | 'uncheck'
  | 'hover'
  | 'wait'
  | 'waitForSelector'
  | 'waitForToast'
  | 'assertVisible'
  | 'assertText'
  | 'assertValue'
  | 'assertUrl'
  | 'screenshot';

export interface TestResult {
  testCase: TestCase;
  status: TestStatus;
  duration: number;
  error?: string;
  screenshots: string[];
  steps: StepResult[];
  timestamp: Date;
}

export interface StepResult {
  step: TestStep;
  status: TestStatus;
  duration: number;
  error?: string;
  screenshot?: string;
}

export interface TestReport {
  url: string;
  timestamp: Date;
  duration: number;
  totalTests: number;
  passed: number;
  failed: number;
  skipped: number;
  passRate: number;
  sections: SectionReport[];
  results: TestResult[];
  config: Config;
}

export interface SectionReport {
  name: string;
  category: TestCategory;
  total: number;
  passed: number;
  failed: number;
  results: TestResult[];
}

export interface CrawlResult {
  pages: PageAnalysis[];
  totalElements: number;
  totalPages: number;
  duration: number;
}

export interface AITestSuggestion {
  testCases: TestCase[];
  insights: string[];
  recommendations: string[];
}

// API Testing Types
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS' | 'HEAD';

export interface ApiEndpoint {
  id: string;
  url: string;
  method: HttpMethod;
  baseUrl: string;
  path: string;
  queryParams?: Record<string, string>;
  headers?: Record<string, string>;
  requestBody?: any;
  responseStatus?: number;
  responseBody?: any;
  responseTime?: number;
  contentType?: string;
  discoveredFrom: string; // URL where this API was called from
  timestamp: Date;
}

export interface ApiTestCase {
  id: string;
  name: string;
  description: string;
  endpoint: ApiEndpoint;
  assertions: ApiAssertion[];
  priority: number;
}

export interface ApiAssertion {
  type: ApiAssertionType;
  expected?: any;
  path?: string; // JSON path for body assertions
  description: string;
}

export type ApiAssertionType =
  | 'status_code'
  | 'response_time'
  | 'content_type'
  | 'body_contains'
  | 'body_equals'
  | 'body_json_path'
  | 'header_exists'
  | 'header_equals'
  | 'not_empty'
  | 'is_array'
  | 'array_length';

export interface ApiTestResult {
  testCase: ApiTestCase;
  status: TestStatus;
  duration: number;
  request: {
    url: string;
    method: HttpMethod;
    headers?: Record<string, string>;
    body?: any;
  };
  response: {
    status: number;
    statusText: string;
    headers: Record<string, string>;
    body: any;
    responseTime: number;
  };
  assertions: ApiAssertionResult[];
  error?: string;
  timestamp: Date;
}

export interface ApiAssertionResult {
  assertion: ApiAssertion;
  passed: boolean;
  actual?: any;
  error?: string;
}

export interface ApiTestReport {
  totalEndpoints: number;
  totalTests: number;
  passed: number;
  failed: number;
  skipped: number;
  passRate: number;
  endpoints: ApiEndpoint[];
  results: ApiTestResult[];
  duration: number;
}

// ============================================
// Recording & Replay Types
// ============================================

export type RecordedActionType = 'click' | 'input' | 'change' | 'select' | 'drag' | 'scroll' | 'keypress' | 'navigation';

export interface RecordedAction {
  id: string;
  type: RecordedActionType;
  timestamp: number;
  selector: string;
  tagName: string;
  text?: string;
  value?: string;
  // For drag actions
  dragStart?: { x: number; y: number };
  dragEnd?: { x: number; y: number };
  // For scroll actions
  scrollX?: number;
  scrollY?: number;
  // For navigation
  url?: string;
  // Screenshots captured
  screenshots: {
    before?: string;
    after?: string;
  };
  // API calls triggered by this action
  apiCalls: ApiEndpoint[];
  // Element info for debugging
  elementInfo: {
    id?: string;
    className?: string;
    name?: string;
    placeholder?: string;
    ariaLabel?: string;
    innerText?: string;
  };
}

export interface RecordedFlow {
  id: string;
  name: string;
  description?: string;
  url: string;
  createdAt: Date;
  updatedAt: Date;
  actions: RecordedAction[];
  totalActions: number;
  // Auth state
  requiresAuth: boolean;
  authMethod?: 'interactive' | 'credentials' | 'session';
  // Metadata
  tags?: string[];
  browserInfo?: {
    viewport: { width: number; height: number };
    userAgent: string;
  };
}

export interface ReplayResult {
  flowId: string;
  flowName: string;
  status: 'passed' | 'failed' | 'partial';
  startTime: Date;
  endTime: Date;
  duration: number;
  totalActions: number;
  completedActions: number;
  failedActions: number;
  actionResults: ReplayActionResult[];
}

export interface ReplayActionResult {
  action: RecordedAction;
  status: 'passed' | 'failed' | 'skipped';
  duration: number;
  error?: string;
  screenshots: {
    expected?: string;  // From recording
    actual?: string;    // From replay
  };
  apiComparison?: {
    expected: ApiEndpoint[];
    actual: ApiEndpoint[];
    matches: boolean;
    differences?: string[];
  };
}

export interface FlowListItem {
  id: string;
  name: string;
  url: string;
  actionCount: number;
  createdAt: Date;
  tags?: string[];
}

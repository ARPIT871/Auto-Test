import {
  ApiTestCase,
  ApiTestResult,
  ApiAssertion,
  ApiAssertionResult,
  TestStatus,
  Config
} from '../types/index.js';
import { logger } from '../utils/logger.js';

export class ApiTestExecutor {
  private config: Config;
  private results: ApiTestResult[] = [];

  constructor(config: Config) {
    this.config = config;
  }

  async executeTests(testCases: ApiTestCase[]): Promise<ApiTestResult[]> {
    logger.info(`Executing ${testCases.length} API tests...`);
    logger.divider();

    for (let i = 0; i < testCases.length; i++) {
      const testCase = testCases[i];
      logger.info(`[${i + 1}/${testCases.length}] ${testCase.name}`);

      const result = await this.executeTest(testCase);
      this.results.push(result);

      if (result.status === 'passed') {
        logger.test('pass', testCase.name);
      } else {
        logger.test('fail', `${testCase.name} - ${result.error}`);
      }
    }

    logger.divider();
    return this.results;
  }

  private async executeTest(testCase: ApiTestCase): Promise<ApiTestResult> {
    const startTime = Date.now();
    const endpoint = testCase.endpoint;

    let response: Response;
    let responseBody: any;
    let responseTime: number;

    try {
      // Make the API request
      const requestStartTime = Date.now();

      const fetchOptions: RequestInit = {
        method: endpoint.method,
        headers: this.prepareHeaders(endpoint.headers),
      };

      // Add body for POST/PUT/PATCH
      if (['POST', 'PUT', 'PATCH'].includes(endpoint.method) && endpoint.requestBody) {
        fetchOptions.body = JSON.stringify(endpoint.requestBody);
      }

      response = await fetch(endpoint.url, fetchOptions);
      responseTime = Date.now() - requestStartTime;

      // Try to parse response body
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        try {
          responseBody = await response.json();
        } catch {
          responseBody = null;
        }
      } else {
        try {
          responseBody = await response.text();
        } catch {
          responseBody = null;
        }
      }

      // Run assertions
      const assertionResults = this.runAssertions(
        testCase.assertions,
        {
          status: response.status,
          statusText: response.statusText,
          headers: this.headersToObject(response.headers),
          body: responseBody,
          responseTime
        }
      );

      const allPassed = assertionResults.every(r => r.passed);

      return {
        testCase,
        status: allPassed ? 'passed' : 'failed',
        duration: Date.now() - startTime,
        request: {
          url: endpoint.url,
          method: endpoint.method,
          headers: endpoint.headers,
          body: endpoint.requestBody
        },
        response: {
          status: response.status,
          statusText: response.statusText,
          headers: this.headersToObject(response.headers),
          body: responseBody,
          responseTime
        },
        assertions: assertionResults,
        error: allPassed ? undefined : this.getFirstError(assertionResults),
        timestamp: new Date()
      };

    } catch (error) {
      return {
        testCase,
        status: 'failed',
        duration: Date.now() - startTime,
        request: {
          url: endpoint.url,
          method: endpoint.method,
          headers: endpoint.headers,
          body: endpoint.requestBody
        },
        response: {
          status: 0,
          statusText: 'Network Error',
          headers: {},
          body: null,
          responseTime: 0
        },
        assertions: [],
        error: error instanceof Error ? error.message : String(error),
        timestamp: new Date()
      };
    }
  }

  private prepareHeaders(headers?: Record<string, string>): HeadersInit {
    const result: Record<string, string> = {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      ...headers
    };

    // Remove redacted headers
    for (const [key, value] of Object.entries(result)) {
      if (value === '[REDACTED]') {
        delete result[key];
      }
    }

    return result;
  }

  private headersToObject(headers: Headers): Record<string, string> {
    const result: Record<string, string> = {};
    headers.forEach((value, key) => {
      result[key] = value;
    });
    return result;
  }

  private runAssertions(
    assertions: ApiAssertion[],
    response: {
      status: number;
      statusText: string;
      headers: Record<string, string>;
      body: any;
      responseTime: number;
    }
  ): ApiAssertionResult[] {
    return assertions.map(assertion => this.runAssertion(assertion, response));
  }

  private runAssertion(
    assertion: ApiAssertion,
    response: {
      status: number;
      statusText: string;
      headers: Record<string, string>;
      body: any;
      responseTime: number;
    }
  ): ApiAssertionResult {
    try {
      switch (assertion.type) {
        case 'status_code':
          return this.assertStatusCode(assertion, response.status);

        case 'response_time':
          return this.assertResponseTime(assertion, response.responseTime);

        case 'content_type':
          return this.assertContentType(assertion, response.headers);

        case 'body_contains':
          return this.assertBodyContains(assertion, response.body);

        case 'body_equals':
          return this.assertBodyEquals(assertion, response.body);

        case 'body_json_path':
          return this.assertJsonPath(assertion, response.body);

        case 'header_exists':
          return this.assertHeaderExists(assertion, response.headers);

        case 'header_equals':
          return this.assertHeaderEquals(assertion, response.headers);

        case 'not_empty':
          return this.assertNotEmpty(assertion, response.body);

        case 'is_array':
          return this.assertIsArray(assertion, response.body);

        case 'array_length':
          return this.assertArrayLength(assertion, response.body);

        default:
          return {
            assertion,
            passed: false,
            error: `Unknown assertion type: ${assertion.type}`
          };
      }
    } catch (error) {
      return {
        assertion,
        passed: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  private assertStatusCode(assertion: ApiAssertion, status: number): ApiAssertionResult {
    const expected = assertion.expected;
    let passed = false;

    if (Array.isArray(expected)) {
      passed = expected.includes(status);
    } else if (typeof expected === 'object' && expected !== null) {
      // Range check
      const min = expected.min ?? 0;
      const max = expected.max ?? 999;
      passed = status >= min && status <= max;
    } else {
      passed = status === expected;
    }

    return {
      assertion,
      passed,
      actual: status,
      error: passed ? undefined : `Expected status ${JSON.stringify(expected)}, got ${status}`
    };
  }

  private assertResponseTime(assertion: ApiAssertion, responseTime: number): ApiAssertionResult {
    const maxTime = assertion.expected as number;
    const passed = responseTime <= maxTime;

    return {
      assertion,
      passed,
      actual: responseTime,
      error: passed ? undefined : `Expected response time <= ${maxTime}ms, got ${responseTime}ms`
    };
  }

  private assertContentType(assertion: ApiAssertion, headers: Record<string, string>): ApiAssertionResult {
    const contentType = headers['content-type'] || '';
    const expected = assertion.expected as string;
    const passed = contentType.includes(expected);

    return {
      assertion,
      passed,
      actual: contentType,
      error: passed ? undefined : `Expected content-type to include "${expected}", got "${contentType}"`
    };
  }

  private assertBodyContains(assertion: ApiAssertion, body: any): ApiAssertionResult {
    const expected = assertion.expected;
    const bodyStr = typeof body === 'string' ? body : JSON.stringify(body);
    const passed = bodyStr.includes(expected);

    return {
      assertion,
      passed,
      actual: bodyStr.substring(0, 100),
      error: passed ? undefined : `Response body does not contain "${expected}"`
    };
  }

  private assertBodyEquals(assertion: ApiAssertion, body: any): ApiAssertionResult {
    const expected = assertion.expected;
    const passed = JSON.stringify(body) === JSON.stringify(expected);

    return {
      assertion,
      passed,
      actual: body,
      error: passed ? undefined : `Response body does not match expected value`
    };
  }

  private assertJsonPath(assertion: ApiAssertion, body: any): ApiAssertionResult {
    if (!assertion.path) {
      return {
        assertion,
        passed: false,
        error: 'JSON path not specified'
      };
    }

    const value = this.getJsonPath(body, assertion.path);

    if (value === undefined) {
      return {
        assertion,
        passed: false,
        actual: undefined,
        error: `Path "${assertion.path}" not found in response`
      };
    }

    if (assertion.expected !== undefined) {
      const passed = value === assertion.expected;
      return {
        assertion,
        passed,
        actual: value,
        error: passed ? undefined : `Expected ${assertion.path} to be ${assertion.expected}, got ${value}`
      };
    }

    // Just check existence
    return {
      assertion,
      passed: true,
      actual: value
    };
  }

  private assertHeaderExists(assertion: ApiAssertion, headers: Record<string, string>): ApiAssertionResult {
    const headerName = assertion.expected as string;
    const passed = headerName.toLowerCase() in this.lowercaseKeys(headers);

    return {
      assertion,
      passed,
      error: passed ? undefined : `Header "${headerName}" not found`
    };
  }

  private assertHeaderEquals(assertion: ApiAssertion, headers: Record<string, string>): ApiAssertionResult {
    const [headerName, expectedValue] = assertion.expected as [string, string];
    const lcHeaders = this.lowercaseKeys(headers);
    const actualValue = lcHeaders[headerName.toLowerCase()];
    const passed = actualValue === expectedValue;

    return {
      assertion,
      passed,
      actual: actualValue,
      error: passed ? undefined : `Expected header "${headerName}" to be "${expectedValue}", got "${actualValue}"`
    };
  }

  private assertNotEmpty(assertion: ApiAssertion, body: any): ApiAssertionResult {
    let passed = false;

    if (Array.isArray(body)) {
      passed = body.length > 0;
    } else if (typeof body === 'object' && body !== null) {
      passed = Object.keys(body).length > 0;
    } else if (typeof body === 'string') {
      passed = body.length > 0;
    }

    return {
      assertion,
      passed,
      actual: typeof body,
      error: passed ? undefined : 'Response body is empty'
    };
  }

  private assertIsArray(assertion: ApiAssertion, body: any): ApiAssertionResult {
    const passed = Array.isArray(body);

    return {
      assertion,
      passed,
      actual: typeof body,
      error: passed ? undefined : `Expected array, got ${typeof body}`
    };
  }

  private assertArrayLength(assertion: ApiAssertion, body: any): ApiAssertionResult {
    if (!Array.isArray(body)) {
      return {
        assertion,
        passed: false,
        error: 'Response is not an array'
      };
    }

    const expected = assertion.expected as number | { min?: number; max?: number };
    let passed = false;

    if (typeof expected === 'number') {
      passed = body.length === expected;
    } else {
      const min = expected.min ?? 0;
      const max = expected.max ?? Infinity;
      passed = body.length >= min && body.length <= max;
    }

    return {
      assertion,
      passed,
      actual: body.length,
      error: passed ? undefined : `Array length ${body.length} does not match expected ${JSON.stringify(expected)}`
    };
  }

  private getJsonPath(obj: any, path: string): any {
    const parts = path.split('.');
    let current = obj;

    for (const part of parts) {
      if (current === null || current === undefined) {
        return undefined;
      }

      // Handle array indexing
      const arrayMatch = part.match(/^(\w+)\[(\d+)\]$/);
      if (arrayMatch) {
        const [, key, index] = arrayMatch;
        current = current[key]?.[parseInt(index)];
      } else {
        current = current[part];
      }
    }

    return current;
  }

  private lowercaseKeys(obj: Record<string, string>): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(obj)) {
      result[key.toLowerCase()] = value;
    }
    return result;
  }

  private getFirstError(results: ApiAssertionResult[]): string {
    const failed = results.find(r => !r.passed);
    return failed?.error || 'Unknown error';
  }

  getResults(): ApiTestResult[] {
    return this.results;
  }
}

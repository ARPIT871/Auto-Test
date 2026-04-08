import { ApiEndpoint, ApiTestCase, ApiAssertion, HttpMethod } from '../types/index.js';
import { logger } from '../utils/logger.js';

export class ApiTestGenerator {
  generateTests(endpoints: ApiEndpoint[]): ApiTestCase[] {
    const testCases: ApiTestCase[] = [];
    let testId = 1;

    for (const endpoint of endpoints) {
      const tests = this.generateEndpointTests(endpoint, testId);
      testCases.push(...tests);
      testId += tests.length;
    }

    // Sort by priority
    testCases.sort((a, b) => a.priority - b.priority);

    logger.info(`Generated ${testCases.length} API test cases from ${endpoints.length} endpoints`);
    return testCases;
  }

  private generateEndpointTests(endpoint: ApiEndpoint, startId: number): ApiTestCase[] {
    const tests: ApiTestCase[] = [];
    const pathName = this.getPathName(endpoint.path);

    // Test 1: Basic availability test (endpoint responds)
    tests.push({
      id: `api_test_${startId}`,
      name: `API: ${endpoint.method} ${pathName} responds`,
      description: `Verify ${endpoint.method} ${endpoint.path} returns a valid response`,
      endpoint,
      assertions: this.generateBasicAssertions(endpoint),
      priority: this.getPriority(endpoint)
    });

    // Test 2: If we have a recorded successful response, test for consistency
    if (endpoint.responseStatus && endpoint.responseStatus >= 200 && endpoint.responseStatus < 300) {
      tests.push({
        id: `api_test_${startId + 1}`,
        name: `API: ${endpoint.method} ${pathName} returns expected status`,
        description: `Verify ${endpoint.method} ${endpoint.path} returns status ${endpoint.responseStatus}`,
        endpoint,
        assertions: [
          {
            type: 'status_code',
            expected: endpoint.responseStatus,
            description: `Response status should be ${endpoint.responseStatus}`
          },
          ...this.generateResponseAssertions(endpoint)
        ],
        priority: this.getPriority(endpoint)
      });
    }

    // Test 3: Performance test (response time)
    if (endpoint.responseTime) {
      tests.push({
        id: `api_test_${startId + 2}`,
        name: `API: ${endpoint.method} ${pathName} responds quickly`,
        description: `Verify ${endpoint.method} ${endpoint.path} responds within acceptable time`,
        endpoint,
        assertions: [
          {
            type: 'response_time',
            expected: Math.max(endpoint.responseTime * 2, 5000), // Allow 2x recorded time or 5s max
            description: `Response time should be under ${Math.max(endpoint.responseTime * 2, 5000)}ms`
          }
        ],
        priority: 3
      });
    }

    // Test 4: Error handling - test without auth (if endpoint had auth)
    if (this.isAuthenticatedEndpoint(endpoint)) {
      tests.push({
        id: `api_test_${startId + 3}`,
        name: `API: ${endpoint.method} ${pathName} requires auth`,
        description: `Verify ${endpoint.method} ${endpoint.path} returns 401/403 without authentication`,
        endpoint: {
          ...endpoint,
          headers: this.removeAuthHeaders(endpoint.headers || {})
        },
        assertions: [
          {
            type: 'status_code',
            expected: [401, 403],
            description: 'Should return 401 or 403 without authentication'
          }
        ],
        priority: 2
      });
    }

    return tests;
  }

  private generateBasicAssertions(endpoint: ApiEndpoint): ApiAssertion[] {
    const assertions: ApiAssertion[] = [];

    // Status code should not be 5xx (server error)
    assertions.push({
      type: 'status_code',
      expected: { min: 100, max: 499 },
      description: 'Should not return server error (5xx)'
    });

    // Response time should be reasonable
    assertions.push({
      type: 'response_time',
      expected: 10000, // 10 seconds max
      description: 'Response time should be under 10 seconds'
    });

    return assertions;
  }

  private generateResponseAssertions(endpoint: ApiEndpoint): ApiAssertion[] {
    const assertions: ApiAssertion[] = [];

    // Check content type for JSON endpoints
    if (endpoint.contentType?.includes('application/json')) {
      assertions.push({
        type: 'content_type',
        expected: 'application/json',
        description: 'Content-Type should be application/json'
      });

      // If we have response body, add structure assertions
      if (endpoint.responseBody) {
        if (Array.isArray(endpoint.responseBody)) {
          assertions.push({
            type: 'is_array',
            description: 'Response should be an array'
          });
        } else if (typeof endpoint.responseBody === 'object') {
          assertions.push({
            type: 'not_empty',
            description: 'Response should not be empty'
          });

          // Check for common response fields
          const body = endpoint.responseBody;
          if ('data' in body) {
            assertions.push({
              type: 'body_json_path',
              path: 'data',
              description: 'Response should have "data" field'
            });
          }
          if ('success' in body) {
            assertions.push({
              type: 'body_json_path',
              path: 'success',
              expected: true,
              description: 'Response "success" should be true'
            });
          }
          if ('status' in body) {
            assertions.push({
              type: 'body_json_path',
              path: 'status',
              description: 'Response should have "status" field'
            });
          }
        }
      }
    }

    return assertions;
  }

  private getPriority(endpoint: ApiEndpoint): number {
    // Higher priority (lower number) for important endpoints
    const method = endpoint.method;
    const path = endpoint.path.toLowerCase();

    // Auth endpoints are critical
    if (path.includes('auth') || path.includes('login') || path.includes('logout')) {
      return 1;
    }

    // Modifying operations are important
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      return 1;
    }

    // User/profile endpoints
    if (path.includes('user') || path.includes('profile') || path.includes('account')) {
      return 2;
    }

    // Default priority
    return 3;
  }

  private getPathName(path: string): string {
    // Extract a readable name from the path
    const parts = path.split('/').filter(p => p && !p.match(/^[0-9a-f-]{20,}$/i));
    if (parts.length === 0) return '/';
    return '/' + parts.slice(-2).join('/');
  }

  private isAuthenticatedEndpoint(endpoint: ApiEndpoint): boolean {
    if (!endpoint.headers) return false;

    const authHeaders = ['authorization', 'x-auth-token', 'x-access-token', 'cookie'];
    return authHeaders.some(h =>
      Object.keys(endpoint.headers!).some(k => k.toLowerCase() === h)
    );
  }

  private removeAuthHeaders(headers: Record<string, string>): Record<string, string> {
    const result: Record<string, string> = {};
    const authHeaders = ['authorization', 'x-auth-token', 'x-access-token', 'cookie'];

    for (const [key, value] of Object.entries(headers)) {
      if (!authHeaders.includes(key.toLowerCase())) {
        result[key] = value;
      }
    }

    return result;
  }

  // Generate tests for specific scenarios
  generateAuthTests(endpoints: ApiEndpoint[]): ApiTestCase[] {
    const authEndpoints = endpoints.filter(e =>
      e.path.toLowerCase().includes('auth') ||
      e.path.toLowerCase().includes('login')
    );

    return this.generateTests(authEndpoints);
  }

  generateCrudTests(endpoints: ApiEndpoint[]): ApiTestCase[] {
    // Group endpoints by resource (common path prefix)
    const resources = new Map<string, ApiEndpoint[]>();

    for (const endpoint of endpoints) {
      const resourcePath = this.getResourcePath(endpoint.path);
      if (!resources.has(resourcePath)) {
        resources.set(resourcePath, []);
      }
      resources.get(resourcePath)!.push(endpoint);
    }

    const tests: ApiTestCase[] = [];
    let testId = 1;

    for (const [resource, resourceEndpoints] of resources) {
      const methods = new Set(resourceEndpoints.map(e => e.method));

      // Check for CRUD operations
      if (methods.has('GET') && methods.has('POST')) {
        tests.push({
          id: `crud_test_${testId++}`,
          name: `CRUD: ${resource} supports Create and Read`,
          description: `Verify ${resource} has working POST and GET endpoints`,
          endpoint: resourceEndpoints.find(e => e.method === 'GET')!,
          assertions: [
            {
              type: 'status_code',
              expected: { min: 200, max: 299 },
              description: 'GET should return success status'
            }
          ],
          priority: 1
        });
      }
    }

    return tests;
  }

  private getResourcePath(path: string): string {
    // Extract resource path (e.g., /api/v1/users/123 -> /api/v1/users)
    const parts = path.split('/');
    const result: string[] = [];

    for (const part of parts) {
      // Skip IDs (UUIDs, numbers)
      if (part.match(/^[0-9]+$/) || part.match(/^[0-9a-f-]{20,}$/i)) {
        break;
      }
      result.push(part);
    }

    return result.join('/') || '/';
  }
}

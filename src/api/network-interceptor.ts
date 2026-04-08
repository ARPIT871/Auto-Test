import { Page, Request, Response } from 'playwright';
import { ApiEndpoint, HttpMethod } from '../types/index.js';
import { logger } from '../utils/logger.js';

export class NetworkInterceptor {
  private endpoints: Map<string, ApiEndpoint> = new Map();
  private allCalls: ApiEndpoint[] = []; // Store all calls with timestamps for correlation
  private page: Page | null = null;
  private baseUrl: string = '';
  private captureStartTime: number = Date.now();
  private activeCapture: { actionId: string; startTime: number } | null = null;
  private actionCorrelations: Map<string, ApiEndpoint[]> = new Map();

  constructor(baseUrl: string) {
    this.baseUrl = new URL(baseUrl).origin;
    this.captureStartTime = Date.now();
  }

  async attach(page: Page): Promise<void> {
    this.page = page;

    // Listen to all requests
    page.on('request', (request) => this.handleRequest(request));
    page.on('response', (response) => this.handleResponse(response));

    logger.debug('Network interceptor attached');
  }

  private handleRequest(request: Request): void {
    const url = request.url();
    const method = request.method() as HttpMethod;

    // Filter: only capture API requests (exclude static assets)
    if (!this.isApiRequest(url, method)) {
      return;
    }

    const parsedUrl = new URL(url);
    const endpointKey = `${method}:${parsedUrl.origin}${parsedUrl.pathname}`;

    // Parse query params
    const queryParams: Record<string, string> = {};
    parsedUrl.searchParams.forEach((value, key) => {
      queryParams[key] = value;
    });

    // Get request body if present
    let requestBody: any = undefined;
    try {
      const postData = request.postData();
      if (postData) {
        try {
          requestBody = JSON.parse(postData);
        } catch {
          requestBody = postData;
        }
      }
    } catch {
      // No post data
    }

    // Get headers (filter sensitive ones)
    const headers: Record<string, string> = {};
    const requestHeaders = request.headers();
    for (const [key, value] of Object.entries(requestHeaders)) {
      // Skip sensitive headers
      if (!['cookie', 'authorization'].includes(key.toLowerCase())) {
        headers[key] = value;
      } else {
        headers[key] = '[REDACTED]';
      }
    }

    const endpoint: ApiEndpoint = {
      id: `api_${this.endpoints.size + 1}`,
      url: url,
      method: method,
      baseUrl: parsedUrl.origin,
      path: parsedUrl.pathname,
      queryParams: Object.keys(queryParams).length > 0 ? queryParams : undefined,
      headers,
      requestBody,
      discoveredFrom: this.page?.url() || '',
      timestamp: new Date()
    };

    this.endpoints.set(endpointKey, endpoint);

    // Store in chronological list for correlation
    this.allCalls.push(endpoint);

    // If we're actively capturing for an action, correlate this call
    if (this.activeCapture) {
      const calls = this.actionCorrelations.get(this.activeCapture.actionId) || [];
      calls.push(endpoint);
      this.actionCorrelations.set(this.activeCapture.actionId, calls);
    }

    logger.debug(`Captured API: ${method} ${parsedUrl.pathname}`);
  }

  private async handleResponse(response: Response): Promise<void> {
    const request = response.request();
    const url = request.url();
    const method = request.method() as HttpMethod;

    if (!this.isApiRequest(url, method)) {
      return;
    }

    const parsedUrl = new URL(url);
    const endpointKey = `${method}:${parsedUrl.origin}${parsedUrl.pathname}`;
    const endpoint = this.endpoints.get(endpointKey);

    if (endpoint) {
      endpoint.responseStatus = response.status();
      endpoint.contentType = response.headers()['content-type'] || '';

      // Try to capture response body for JSON responses
      if (endpoint.contentType.includes('application/json')) {
        try {
          endpoint.responseBody = await response.json();
        } catch {
          // Response body not available or not JSON
        }
      }

      // Calculate response time (approximate)
      const timing = response.request().timing();
      if (timing.responseEnd > 0) {
        endpoint.responseTime = timing.responseEnd - timing.requestStart;
      }

      this.endpoints.set(endpointKey, endpoint);
    }
  }

  private isApiRequest(url: string, method: HttpMethod): boolean {
    // Skip browser internal URLs
    if (url.startsWith('chrome://') || url.startsWith('devtools://')) {
      return false;
    }

    // Skip data URLs
    if (url.startsWith('data:')) {
      return false;
    }

    const parsedUrl = new URL(url);
    const pathname = parsedUrl.pathname.toLowerCase();
    const extension = pathname.split('.').pop() || '';

    // Skip static assets by extension
    const staticExtensions = [
      'js', 'css', 'png', 'jpg', 'jpeg', 'gif', 'svg', 'ico', 'woff', 'woff2',
      'ttf', 'eot', 'mp4', 'webm', 'mp3', 'wav', 'pdf', 'zip', 'map'
    ];
    if (staticExtensions.includes(extension)) {
      return false;
    }

    // Skip common static paths
    const staticPaths = ['/static/', '/assets/', '/public/', '/_next/', '/favicon'];
    if (staticPaths.some(p => pathname.includes(p))) {
      return false;
    }

    // Include common API patterns
    const apiPatterns = [
      '/api/',
      '/v1/',
      '/v2/',
      '/v3/',
      '/graphql',
      '/rest/',
      '/service/',
      '/backend/'
    ];

    // Check if it matches API patterns
    const isApiPath = apiPatterns.some(p => pathname.includes(p));

    // Also include if it's a POST/PUT/PATCH/DELETE (likely API calls)
    const isModifyingMethod = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);

    // Include if response is JSON (will be detected later)
    // For now, include all XHR-like requests
    return isApiPath || isModifyingMethod || method !== 'GET';
  }

  getEndpoints(): ApiEndpoint[] {
    return Array.from(this.endpoints.values());
  }

  getEndpointsByMethod(method: HttpMethod): ApiEndpoint[] {
    return this.getEndpoints().filter(e => e.method === method);
  }

  getEndpointsByPath(pathPattern: string): ApiEndpoint[] {
    const regex = new RegExp(pathPattern);
    return this.getEndpoints().filter(e => regex.test(e.path));
  }

  clear(): void {
    this.endpoints.clear();
  }

  getSummary(): { total: number; byMethod: Record<HttpMethod, number> } {
    const endpoints = this.getEndpoints();
    const byMethod: Record<string, number> = {};

    for (const endpoint of endpoints) {
      byMethod[endpoint.method] = (byMethod[endpoint.method] || 0) + 1;
    }

    return {
      total: endpoints.length,
      byMethod: byMethod as Record<HttpMethod, number>
    };
  }

  // ============================================
  // Action Correlation Methods
  // ============================================

  /**
   * Get API calls that occurred after a given timestamp
   * Used for correlating UI actions with their resulting API calls
   */
  getRecentCalls(sinceTimestamp: number): ApiEndpoint[] {
    return this.allCalls.filter(call =>
      call.timestamp && new Date(call.timestamp).getTime() > sinceTimestamp
    );
  }

  /**
   * Start capturing API calls for a specific action
   */
  startCapture(actionId: string): void {
    this.activeCapture = {
      actionId,
      startTime: Date.now()
    };
    this.actionCorrelations.set(actionId, []);
  }

  /**
   * Stop capturing and return the correlated API calls
   */
  stopCapture(actionId: string): ApiEndpoint[] {
    this.activeCapture = null;
    return this.actionCorrelations.get(actionId) || [];
  }

  /**
   * Get all API calls correlated with a specific action
   */
  getCallsForAction(actionId: string): ApiEndpoint[] {
    return this.actionCorrelations.get(actionId) || [];
  }

  /**
   * Get all API calls in chronological order
   */
  getAllCalls(): ApiEndpoint[] {
    return [...this.allCalls];
  }

  /**
   * Reset capture state (useful when starting a new recording)
   */
  resetCapture(): void {
    this.allCalls = [];
    this.actionCorrelations.clear();
    this.activeCapture = null;
    this.captureStartTime = Date.now();
  }
}

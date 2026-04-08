#!/usr/bin/env node

/**
 * AutoTest MCP Server
 *
 * Exposes automated web testing capabilities via Model Context Protocol (MCP).
 * Can be used with Claude Desktop, Claude Code, or any MCP-compatible client.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { mkdir, readFile, readdir } from 'fs/promises';
import { join } from 'path';

// Import autotest modules
import { Config, AIProvider, TestReport, TestResult } from './types/index.js';
import { getConfig, getApiKey, getOllamaConfig } from './core/config.js';
import { Crawler } from './core/crawler.js';
import { TestGenerator } from './core/test-generator.js';
import { TestExecutor } from './core/test-executor.js';
import { CodebaseAnalyzer } from './core/codebase-analyzer.js';
import { CodeTestGenerator } from './core/code-test-generator.js';
import { NetworkInterceptor, ApiTestGenerator, ApiTestExecutor } from './api/index.js';
import { OllamaProvider } from './ai/ollama-client.js';

// Tool input schemas
const RunTestsSchema = z.object({
  url: z.string().url().describe('The URL of the web application to test'),
  depth: z.number().optional().default(2).describe('Crawl depth (1-5)'),
  aiProvider: z.enum(['claude', 'openai', 'gemini', 'ollama']).optional().default('claude').describe('AI provider to use'),
  headless: z.boolean().optional().default(true).describe('Run browser in headless mode'),
  sections: z.array(z.string()).optional().default(['buttons', 'forms', 'toasts', 'navigation']).describe('Test sections to include'),
});

const AnalyzeCodebaseSchema = z.object({
  path: z.string().describe('Path to the source code directory'),
  aiProvider: z.enum(['claude', 'openai', 'gemini', 'ollama']).optional().default('claude').describe('AI provider to use'),
  framework: z.enum(['jest', 'vitest', 'playwright', 'mocha']).optional().default('vitest').describe('Test framework to use'),
  dryRun: z.boolean().optional().default(false).describe('If true, only analyze without generating tests'),
});

const CrawlWebsiteSchema = z.object({
  url: z.string().url().describe('The URL to crawl'),
  depth: z.number().optional().default(2).describe('Crawl depth'),
});

const ApiTestSchema = z.object({
  url: z.string().url().describe('The URL to capture API calls from'),
  headless: z.boolean().optional().default(true).describe('Run browser in headless mode'),
});

const CheckOllamaSchema = z.object({});

// Create the MCP server
const server = new Server(
  {
    name: 'autotest',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
      resources: {},
    },
  }
);

// List available tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'run_web_tests',
        description: 'Run automated UI tests on a web application. Crawls the site, discovers elements (buttons, forms, links), generates AI-powered test cases, and executes them.',
        inputSchema: {
          type: 'object',
          properties: {
            url: { type: 'string', description: 'The URL of the web application to test' },
            depth: { type: 'number', description: 'Crawl depth (1-5)', default: 2 },
            aiProvider: { type: 'string', enum: ['claude', 'openai', 'gemini', 'ollama'], description: 'AI provider', default: 'claude' },
            headless: { type: 'boolean', description: 'Run browser in headless mode', default: true },
            sections: { type: 'array', items: { type: 'string' }, description: 'Test sections', default: ['buttons', 'forms', 'toasts', 'navigation'] },
          },
          required: ['url'],
        },
      },
      {
        name: 'analyze_codebase',
        description: 'Analyze source code and generate unit/integration tests. Scans for React/Vue/Angular components, functions, classes, and API endpoints.',
        inputSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Path to source code directory' },
            aiProvider: { type: 'string', enum: ['claude', 'openai', 'gemini', 'ollama'], description: 'AI provider', default: 'claude' },
            framework: { type: 'string', enum: ['jest', 'vitest', 'playwright', 'mocha'], description: 'Test framework', default: 'vitest' },
            dryRun: { type: 'boolean', description: 'Analyze only, do not generate files', default: false },
          },
          required: ['path'],
        },
      },
      {
        name: 'crawl_website',
        description: 'Crawl a website and analyze its structure. Returns information about pages, elements, forms, and links without running tests.',
        inputSchema: {
          type: 'object',
          properties: {
            url: { type: 'string', description: 'The URL to crawl' },
            depth: { type: 'number', description: 'Crawl depth', default: 2 },
          },
          required: ['url'],
        },
      },
      {
        name: 'test_api_endpoints',
        description: 'Capture and test API endpoints by intercepting network requests from a web page.',
        inputSchema: {
          type: 'object',
          properties: {
            url: { type: 'string', description: 'The URL to capture API calls from' },
            headless: { type: 'boolean', description: 'Run browser in headless mode', default: true },
          },
          required: ['url'],
        },
      },
      {
        name: 'check_ollama_status',
        description: 'Check if Ollama (local LLM) is running and available for test generation.',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
    ],
  };
});

// List resources (test reports, recorded flows)
server.setRequestHandler(ListResourcesRequestSchema, async () => {
  const resources = [];

  // List test reports
  try {
    const reportsDir = join(process.cwd(), 'autotest-results');
    const files = await readdir(reportsDir);
    const jsonReports = files.filter(f => f.endsWith('.json'));

    for (const file of jsonReports) {
      resources.push({
        uri: `autotest://reports/${file}`,
        name: file,
        description: 'Test report',
        mimeType: 'application/json',
      });
    }
  } catch {
    // No reports directory
  }

  // List test flows
  try {
    const flowsDir = join(process.cwd(), 'test-flows');
    const files = await readdir(flowsDir);
    const flowFiles = files.filter(f => f.endsWith('.json'));

    for (const file of flowFiles) {
      resources.push({
        uri: `autotest://flows/${file}`,
        name: file,
        description: 'Recorded test flow',
        mimeType: 'application/json',
      });
    }
  } catch {
    // No flows directory
  }

  return { resources };
});

// Read a resource
server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  const uri = request.params.uri;

  if (uri.startsWith('autotest://reports/')) {
    const filename = uri.replace('autotest://reports/', '');
    const filePath = join(process.cwd(), 'autotest-results', filename);
    const content = await readFile(filePath, 'utf-8');
    return {
      contents: [{ uri, mimeType: 'application/json', text: content }],
    };
  }

  if (uri.startsWith('autotest://flows/')) {
    const filename = uri.replace('autotest://flows/', '');
    const filePath = join(process.cwd(), 'test-flows', filename);
    const content = await readFile(filePath, 'utf-8');
    return {
      contents: [{ uri, mimeType: 'application/json', text: content }],
    };
  }

  throw new Error(`Unknown resource: ${uri}`);
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case 'run_web_tests':
        return await handleRunTests(args);

      case 'analyze_codebase':
        return await handleAnalyzeCodebase(args);

      case 'crawl_website':
        return await handleCrawlWebsite(args);

      case 'test_api_endpoints':
        return await handleApiTests(args);

      case 'check_ollama_status':
        return await handleCheckOllama();

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    return {
      content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
      isError: true,
    };
  }
});

// Tool handlers
async function handleRunTests(args: unknown) {
  const input = RunTestsSchema.parse(args);

  const config: Config = getConfig({
    url: input.url,
    depth: input.depth,
    aiProvider: input.aiProvider as AIProvider,
    sections: input.sections,
    timeout: 30000,
    headless: input.headless,
    screenshotOnFailure: true,
    outputDir: './autotest-results',
  });

  await mkdir(config.outputDir, { recursive: true });

  // Crawl
  const crawler = new Crawler(config);
  let crawlResult;
  try {
    crawlResult = await crawler.crawl();
  } finally {
    await crawler.close();
  }

  // Generate tests
  const testGenerator = new TestGenerator(config);
  const testCases = await testGenerator.generateTests(crawlResult.pages);

  // Execute tests
  const executor = new TestExecutor(config);
  let results: TestResult[];
  try {
    results = await executor.executeTests(testCases);
  } finally {
    await executor.close();
  }

  // Build summary
  const passed = results.filter(r => r.status === 'passed').length;
  const failed = results.filter(r => r.status === 'failed').length;

  const summary = {
    url: input.url,
    pagesAnalyzed: crawlResult.totalPages,
    elementsFound: crawlResult.totalElements,
    testsGenerated: testCases.length,
    testsExecuted: results.length,
    passed,
    failed,
    passRate: results.length > 0 ? ((passed / results.length) * 100).toFixed(1) + '%' : 'N/A',
    failedTests: results
      .filter(r => r.status === 'failed')
      .map(r => ({
        name: r.testCase.name,
        error: r.error,
      })),
  };

  return {
    content: [
      {
        type: 'text',
        text: `## Test Results for ${input.url}\n\n` +
          `- Pages Analyzed: ${summary.pagesAnalyzed}\n` +
          `- Elements Found: ${summary.elementsFound}\n` +
          `- Tests Generated: ${summary.testsGenerated}\n` +
          `- Tests Passed: ${summary.passed}\n` +
          `- Tests Failed: ${summary.failed}\n` +
          `- Pass Rate: ${summary.passRate}\n\n` +
          (summary.failedTests.length > 0
            ? `### Failed Tests:\n${summary.failedTests.map(t => `- **${t.name}**: ${t.error}`).join('\n')}`
            : '### All tests passed!'),
      },
    ],
  };
}

async function handleAnalyzeCodebase(args: unknown) {
  const input = AnalyzeCodebaseSchema.parse(args);
  const sourcePath = join(process.cwd(), input.path);

  const analyzer = new CodebaseAnalyzer(sourcePath);
  const analyses = await analyzer.analyze();

  if (input.dryRun) {
    // Just return analysis
    const summary = analyzer.buildSummary(analyses);

    const stats = {
      totalFiles: analyses.length,
      components: analyses.filter(a => a.type === 'component').length,
      apiRoutes: analyses.filter(a => a.type === 'api').length,
      utilities: analyses.filter(a => a.type === 'utility').length,
      functions: analyses.reduce((sum, a) => sum + a.analysis.functions.length, 0),
      classes: analyses.reduce((sum, a) => sum + a.analysis.classes.length, 0),
    };

    return {
      content: [
        {
          type: 'text',
          text: `## Codebase Analysis\n\n` +
            `- Total Files: ${stats.totalFiles}\n` +
            `- Components: ${stats.components}\n` +
            `- API Routes: ${stats.apiRoutes}\n` +
            `- Utilities: ${stats.utilities}\n` +
            `- Functions: ${stats.functions}\n` +
            `- Classes: ${stats.classes}\n\n` +
            summary,
        },
      ],
    };
  }

  // Generate tests
  const generator = new CodeTestGenerator({
    sourcePath,
    outputPath: './generated-tests',
    aiProvider: input.aiProvider as AIProvider,
    framework: input.framework,
  });

  const tests = await generator.generate();

  return {
    content: [
      {
        type: 'text',
        text: `## Generated Tests\n\n` +
          `- Test Files Created: ${tests.length}\n` +
          `- Total Tests: ${tests.reduce((sum, t) => sum + t.testsCount, 0)}\n` +
          `- Framework: ${input.framework}\n` +
          `- Output Directory: ./generated-tests\n\n` +
          `### Files:\n${tests.map(t => `- ${t.testFilePath} (${t.testsCount} tests)`).join('\n')}`,
      },
    ],
  };
}

async function handleCrawlWebsite(args: unknown) {
  const input = CrawlWebsiteSchema.parse(args);

  const config: Config = getConfig({
    url: input.url,
    depth: input.depth,
    aiProvider: 'claude',
    sections: [],
    timeout: 30000,
    headless: true,
    screenshotOnFailure: false,
    outputDir: './autotest-results',
  });

  const crawler = new Crawler(config);
  let result;
  try {
    result = await crawler.crawl();
  } finally {
    await crawler.close();
  }

  const pagesSummary = result.pages.map(page => ({
    url: page.url,
    title: page.title,
    buttons: page.elements.filter(e => e.type === 'button').length,
    inputs: page.elements.filter(e => e.type === 'input').length,
    links: page.links.length,
    forms: page.forms.length,
  }));

  return {
    content: [
      {
        type: 'text',
        text: `## Crawl Results for ${input.url}\n\n` +
          `- Total Pages: ${result.totalPages}\n` +
          `- Total Elements: ${result.totalElements}\n\n` +
          `### Pages:\n${pagesSummary.map(p =>
            `#### ${p.title || p.url}\n` +
            `- Buttons: ${p.buttons}\n` +
            `- Inputs: ${p.inputs}\n` +
            `- Links: ${p.links}\n` +
            `- Forms: ${p.forms}\n`
          ).join('\n')}`,
      },
    ],
  };
}

async function handleApiTests(args: unknown) {
  const input = ApiTestSchema.parse(args);

  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: input.headless });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();

  const interceptor = new NetworkInterceptor(input.url);
  await interceptor.attach(page);

  try {
    await page.goto(input.url, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(3000);

    // Scroll to trigger lazy-loaded APIs
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(2000);

    const endpoints = interceptor.getEndpoints();
    const summary = interceptor.getSummary();

    // Generate and execute API tests
    const apiTestGenerator = new ApiTestGenerator();
    const apiTestCases = apiTestGenerator.generateTests(endpoints);

    const apiExecutor = new ApiTestExecutor({
      url: input.url,
      depth: 0,
      aiProvider: 'claude',
      sections: [],
      timeout: 30000,
      headless: true,
      screenshotOnFailure: false,
      outputDir: './autotest-results',
    });
    const apiResults = await apiExecutor.executeTests(apiTestCases);

    const passed = apiResults.filter(r => r.status === 'passed').length;
    const failed = apiResults.filter(r => r.status === 'failed').length;

    return {
      content: [
        {
          type: 'text',
          text: `## API Test Results for ${input.url}\n\n` +
            `### Captured Endpoints:\n` +
            `- Total: ${summary.total}\n` +
            Object.entries(summary.byMethod).map(([method, count]) => `- ${method}: ${count}`).join('\n') + '\n\n' +
            `### Test Results:\n` +
            `- Tests Run: ${apiResults.length}\n` +
            `- Passed: ${passed}\n` +
            `- Failed: ${failed}\n` +
            `- Pass Rate: ${apiResults.length > 0 ? ((passed / apiResults.length) * 100).toFixed(1) : 0}%\n\n` +
            `### Endpoints:\n${endpoints.slice(0, 20).map(e => `- \`${e.method} ${e.path}\``).join('\n')}` +
            (endpoints.length > 20 ? `\n...and ${endpoints.length - 20} more` : ''),
        },
      ],
    };
  } finally {
    await browser.close();
  }
}

async function handleCheckOllama() {
  const provider = new OllamaProvider();
  const health = await provider.checkHealth();
  const config = getOllamaConfig();

  if (health.ok) {
    return {
      content: [
        {
          type: 'text',
          text: `## Ollama Status: Connected\n\n` +
            `- URL: ${config.baseUrl}\n` +
            `- Model: ${config.model}\n` +
            `- Status: Ready for test generation\n\n` +
            `You can now use \`ollama\` as the AI provider for test generation.`,
        },
      ],
    };
  } else {
    return {
      content: [
        {
          type: 'text',
          text: `## Ollama Status: Not Available\n\n` +
            `- URL: ${config.baseUrl}\n` +
            `- Model: ${config.model}\n` +
            `- Error: ${health.error}\n\n` +
            `### Troubleshooting:\n` +
            `1. Start Ollama: \`ollama serve\`\n` +
            `2. Pull a model: \`ollama pull ${config.model}\`\n` +
            `3. Verify it's running: \`curl ${config.baseUrl}/api/tags\``,
        },
      ],
      isError: true,
    };
  }
}

// Start the server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('AutoTest MCP Server running on stdio');
}

main().catch(console.error);

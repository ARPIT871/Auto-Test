import { mkdir, writeFile } from 'fs/promises';
import { join, dirname, basename } from 'path';
import { CodebaseAnalyzer, FileAnalysis } from './codebase-analyzer.js';
import { ClaudeProvider } from '../ai/claude-client.js';
import { OpenAIProvider } from '../ai/openai-client.js';
import { GeminiProvider } from '../ai/gemini-client.js';
import { OllamaProvider } from '../ai/ollama-client.js';
import { AIProvider as AIProviderType } from '../types/index.js';
import { logger } from '../utils/logger.js';
import { CODE_TEST_GENERATION_PROMPT } from '../ai/prompts.js';

export interface GeneratedTest {
  filePath: string;
  testFilePath: string;
  framework: string;
  content: string;
  testsCount: number;
}

export interface CodeTestConfig {
  sourcePath: string;
  outputPath: string;
  aiProvider: AIProviderType;
  framework?: 'jest' | 'vitest' | 'playwright' | 'mocha';
  includeE2e?: boolean;
  maxFilesPerBatch?: number;
}

export class CodeTestGenerator {
  private config: CodeTestConfig;
  private analyzer: CodebaseAnalyzer;

  constructor(config: CodeTestConfig) {
    this.config = {
      framework: 'vitest',
      includeE2e: false,
      maxFilesPerBatch: 5,
      ...config
    };
    this.analyzer = new CodebaseAnalyzer(config.sourcePath);
  }

  async generate(): Promise<GeneratedTest[]> {
    logger.info('Scanning codebase...');
    const analyses = await this.analyzer.analyze();

    // Filter out test files and config files
    const testableFiles = analyses.filter(
      a => a.type !== 'test' && a.type !== 'config' && a.type !== 'style'
    );

    logger.info(`Found ${testableFiles.length} files to generate tests for`);

    const generatedTests: GeneratedTest[] = [];

    // Process in batches to avoid overwhelming the AI
    const batches = this.batchFiles(testableFiles, this.config.maxFilesPerBatch!);

    for (let i = 0; i < batches.length; i++) {
      logger.info(`Processing batch ${i + 1}/${batches.length}...`);

      const batch = batches[i];
      const tests = await this.generateTestsForBatch(batch);
      generatedTests.push(...tests);
    }

    // Write test files
    await this.writeTestFiles(generatedTests);

    return generatedTests;
  }

  private batchFiles(files: FileAnalysis[], batchSize: number): FileAnalysis[][] {
    const batches: FileAnalysis[][] = [];
    for (let i = 0; i < files.length; i += batchSize) {
      batches.push(files.slice(i, i + batchSize));
    }
    return batches;
  }

  private async generateTestsForBatch(files: FileAnalysis[]): Promise<GeneratedTest[]> {
    const tests: GeneratedTest[] = [];

    for (const file of files) {
      try {
        const test = await this.generateTestForFile(file);
        if (test) {
          tests.push(test);
        }
      } catch (error) {
        logger.warn(`Failed to generate test for ${file.relativePath}: ${error}`);
      }
    }

    return tests;
  }

  private async generateTestForFile(file: FileAnalysis): Promise<GeneratedTest | null> {
    // Skip files with no testable content
    if (
      file.analysis.functions.length === 0 &&
      file.analysis.classes.length === 0 &&
      file.analysis.components.length === 0 &&
      file.analysis.apiEndpoints.length === 0
    ) {
      return null;
    }

    logger.debug(`Generating tests for: ${file.relativePath}`);

    const prompt = this.buildPrompt(file);
    const aiResponse = await this.callAI(prompt);

    if (!aiResponse) {
      return null;
    }

    const testContent = this.parseAIResponse(aiResponse, file);
    const testFilePath = this.getTestFilePath(file.relativePath);

    return {
      filePath: file.relativePath,
      testFilePath,
      framework: this.config.framework!,
      content: testContent,
      testsCount: this.countTests(testContent)
    };
  }

  private buildPrompt(file: FileAnalysis): string {
    let prompt = `Generate ${this.config.framework} tests for the following file:\n\n`;
    prompt += `## File: ${file.relativePath}\n`;
    prompt += `## Language: ${file.language}\n`;
    prompt += `## Type: ${file.type}\n\n`;

    prompt += `### Code:\n\`\`\`${file.language}\n${file.content}\n\`\`\`\n\n`;

    prompt += `### Analysis:\n`;

    if (file.analysis.functions.length > 0) {
      prompt += `Functions:\n`;
      for (const func of file.analysis.functions) {
        prompt += `- ${func.name}(${func.params.join(', ')})${func.isAsync ? ' async' : ''}\n`;
      }
    }

    if (file.analysis.classes.length > 0) {
      prompt += `Classes:\n`;
      for (const cls of file.analysis.classes) {
        prompt += `- ${cls.name}\n`;
      }
    }

    if (file.analysis.components.length > 0) {
      prompt += `Components:\n`;
      for (const comp of file.analysis.components) {
        prompt += `- ${comp.name} (${comp.type}) - Props: ${comp.props.join(', ') || 'none'}\n`;
      }
    }

    if (file.analysis.apiEndpoints.length > 0) {
      prompt += `API Endpoints:\n`;
      for (const endpoint of file.analysis.apiEndpoints) {
        prompt += `- ${endpoint.method} ${endpoint.path}\n`;
      }
    }

    prompt += `\n### Requirements:\n`;
    prompt += `1. Use ${this.config.framework} test framework\n`;
    prompt += `2. Include describe blocks for each function/class/component\n`;
    prompt += `3. Test both success and error cases\n`;
    prompt += `4. Use meaningful test descriptions\n`;
    prompt += `5. Include edge cases where applicable\n`;
    prompt += `6. For React components, use @testing-library/react\n`;
    prompt += `7. For API endpoints, mock the request/response\n\n`;

    prompt += `Generate complete, runnable test code. Only output the test code, no explanations.`;

    return prompt;
  }

  private async callAI(prompt: string): Promise<string | null> {
    try {
      let response: string;

      switch (this.config.aiProvider) {
        case 'openai':
          response = await this.callOpenAI(prompt);
          break;
        case 'gemini':
          response = await this.callGemini(prompt);
          break;
        case 'ollama':
          response = await this.callOllama(prompt);
          break;
        case 'claude':
        default:
          response = await this.callClaude(prompt);
      }

      return response;
    } catch (error) {
      logger.warn(`AI call failed: ${error}`);
      return null;
    }
  }

  private async callClaude(prompt: string): Promise<string> {
    const provider = new ClaudeProvider();
    // Use the provider's internal method by making a test suggestion call
    // This is a workaround - in a full implementation, we'd add a generic chat method
    const result = await this.genericAICall(prompt, 'claude');
    return result;
  }

  private async callOpenAI(prompt: string): Promise<string> {
    return this.genericAICall(prompt, 'openai');
  }

  private async callGemini(prompt: string): Promise<string> {
    return this.genericAICall(prompt, 'gemini');
  }

  private async callOllama(prompt: string): Promise<string> {
    const provider = new OllamaProvider();
    return provider.generateCodeTests(prompt);
  }

  private async genericAICall(prompt: string, provider: 'claude' | 'openai' | 'gemini'): Promise<string> {
    // Import dynamically to avoid circular dependencies
    const { getApiKey } = await import('./config.js');

    if (provider === 'claude') {
      const Anthropic = (await import('@anthropic-ai/sdk')).default;
      const apiKey = getApiKey('claude');
      if (!apiKey) throw new Error('Claude API key not set');

      const client = new Anthropic({ apiKey });
      const response = await client.messages.create({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 4096,
        messages: [{ role: 'user', content: prompt }]
      });

      const content = response.content[0];
      return content.type === 'text' ? content.text : '';
    }

    if (provider === 'openai') {
      const OpenAI = (await import('openai')).default;
      const apiKey = getApiKey('openai');
      if (!apiKey) throw new Error('OpenAI API key not set');

      const client = new OpenAI({ apiKey });
      const response = await client.chat.completions.create({
        model: 'gpt-4-turbo-preview',
        max_tokens: 4096,
        messages: [{ role: 'user', content: prompt }]
      });

      return response.choices[0]?.message?.content || '';
    }

    if (provider === 'gemini') {
      const { GoogleGenerativeAI } = await import('@google/generative-ai');
      const apiKey = getApiKey('gemini');
      if (!apiKey) throw new Error('Gemini API key not set');

      const client = new GoogleGenerativeAI(apiKey);
      const model = client.getGenerativeModel({ model: 'gemini-1.5-pro' });
      const result = await model.generateContent(prompt);
      return result.response.text();
    }

    return '';
  }

  private parseAIResponse(response: string, file: FileAnalysis): string {
    // Extract code blocks
    const codeBlockMatch = response.match(/```(?:typescript|javascript|tsx|jsx)?\n([\s\S]*?)```/);
    let code = codeBlockMatch ? codeBlockMatch[1] : response;

    // If no imports, add them based on framework
    if (!code.includes('import') && !code.includes('require')) {
      code = this.addImports(code, file);
    }

    return code.trim();
  }

  private addImports(code: string, file: FileAnalysis): string {
    let imports = '';

    if (this.config.framework === 'vitest') {
      imports += `import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';\n`;
    } else if (this.config.framework === 'jest') {
      imports += `import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';\n`;
    }

    // Add component testing imports
    if (file.analysis.components.some(c => c.type === 'react')) {
      imports += `import { render, screen, fireEvent } from '@testing-library/react';\n`;
    }

    // Add import for the file being tested
    const importPath = file.relativePath.replace(/\.(tsx?|jsx?)$/, '');
    const exportedItems = file.analysis.exports;
    if (exportedItems.length > 0) {
      imports += `import { ${exportedItems.join(', ')} } from '../${importPath}';\n`;
    }

    imports += '\n';

    return imports + code;
  }

  private getTestFilePath(sourcePath: string): string {
    const ext = sourcePath.match(/\.(tsx?|jsx?)$/)?.[0] || '.ts';
    const testExt = ext.replace('.', '.test.');
    const baseName = basename(sourcePath).replace(/\.(tsx?|jsx?)$/, testExt);
    const dir = dirname(sourcePath);

    return join('__tests__', dir, baseName);
  }

  private countTests(content: string): number {
    const itMatches = content.match(/\bit\s*\(/g) || [];
    const testMatches = content.match(/\btest\s*\(/g) || [];
    return itMatches.length + testMatches.length;
  }

  private async writeTestFiles(tests: GeneratedTest[]): Promise<void> {
    for (const test of tests) {
      const fullPath = join(this.config.outputPath, test.testFilePath);
      const dir = dirname(fullPath);

      await mkdir(dir, { recursive: true });
      await writeFile(fullPath, test.content, 'utf-8');

      logger.success(`Generated: ${test.testFilePath} (${test.testsCount} tests)`);
    }
  }
}

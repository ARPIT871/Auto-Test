import { AIProvider } from './ai-provider.js';
import { ClaudeProvider } from './claude-client.js';
import { OpenAIProvider } from './openai-client.js';
import { GeminiProvider } from './gemini-client.js';
import { OllamaProvider } from './ollama-client.js';
import { AIProvider as AIProviderType, PageAnalysis, AITestSuggestion, TestCase } from '../types/index.js';
import { logger } from '../utils/logger.js';

export class TestSuggester {
  private provider: AIProvider;

  constructor(providerType: AIProviderType = 'claude') {
    this.provider = this.createProvider(providerType);
  }

  private createProvider(providerType: AIProviderType): AIProvider {
    switch (providerType) {
      case 'openai':
        return new OpenAIProvider();
      case 'gemini':
        return new GeminiProvider();
      case 'ollama':
        return new OllamaProvider();
      case 'claude':
      default:
        return new ClaudeProvider();
    }
  }

  async generateSuggestions(pages: PageAnalysis[]): Promise<AITestSuggestion> {
    logger.info(`Using ${this.provider.name} for AI-powered test generation...`);

    try {
      return await this.provider.generateTestSuggestions(pages);
    } catch (error) {
      logger.warn(`AI test generation failed: ${error}`);
      return {
        testCases: [],
        insights: ['AI test generation unavailable - using basic analysis'],
        recommendations: ['Configure AI API key for enhanced test suggestions']
      };
    }
  }

  async analyzeFailure(testCase: TestCase, error: string): Promise<string> {
    try {
      return await this.provider.analyzeFailure(testCase, error);
    } catch {
      return 'Failure analysis unavailable';
    }
  }

  async suggestFix(testCase: TestCase, error: string): Promise<string> {
    try {
      return await this.provider.suggestFix(testCase, error);
    } catch {
      return 'Fix suggestion unavailable';
    }
  }

  switchProvider(providerType: AIProviderType): void {
    this.provider = this.createProvider(providerType);
    logger.info(`Switched to ${this.provider.name} provider`);
  }

  getProviderName(): string {
    return this.provider.name;
  }
}

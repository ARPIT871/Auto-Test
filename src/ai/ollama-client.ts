import { BaseAIProvider } from './ai-provider.js';
import { PageAnalysis, AITestSuggestion, TestCase } from '../types/index.js';
import { getOllamaConfig } from '../core/config.js';
import { logger } from '../utils/logger.js';
import { TEST_GENERATION_PROMPT, FAILURE_ANALYSIS_PROMPT, FIX_SUGGESTION_PROMPT, CODE_TEST_GENERATION_PROMPT } from './prompts.js';

interface OllamaResponse {
  model: string;
  created_at: string;
  response: string;
  done: boolean;
}

interface OllamaChatResponse {
  model: string;
  created_at: string;
  message: {
    role: string;
    content: string;
  };
  done: boolean;
}

export class OllamaProvider extends BaseAIProvider {
  name = 'Ollama';
  private baseUrl: string;
  private model: string;

  constructor() {
    super();
    const config = getOllamaConfig();
    this.baseUrl = config.baseUrl;
    this.model = config.model;
  }

  private async chat(prompt: string, systemPrompt?: string): Promise<string> {
    const messages = [];

    if (systemPrompt) {
      messages.push({ role: 'system', content: systemPrompt });
    }
    messages.push({ role: 'user', content: prompt });

    try {
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          messages,
          stream: false,
          options: {
            temperature: 0.7,
            num_predict: 4096
          }
        })
      });

      if (!response.ok) {
        throw new Error(`Ollama API error: ${response.status} ${response.statusText}`);
      }

      const data = await response.json() as OllamaChatResponse;
      return data.message?.content || '';
    } catch (error) {
      // Try generate endpoint as fallback
      return this.generate(prompt);
    }
  }

  private async generate(prompt: string): Promise<string> {
    const response = await fetch(`${this.baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        prompt,
        stream: false,
        options: {
          temperature: 0.7,
          num_predict: 4096
        }
      })
    });

    if (!response.ok) {
      throw new Error(`Ollama API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json() as OllamaResponse;
    return data.response || '';
  }

  async generateTestSuggestions(pages: PageAnalysis[]): Promise<AITestSuggestion> {
    logger.info(`Generating test suggestions with Ollama (${this.model})...`);

    const pageSummary = this.buildPageSummary(pages);

    try {
      const content = await this.chat(
        TEST_GENERATION_PROMPT.replace('{{PAGE_SUMMARY}}', pageSummary),
        'You are an expert QA engineer specializing in automated web testing. Generate comprehensive test cases based on the provided page analysis. Always respond with valid JSON.'
      );

      return this.parseAISuggestions(content);
    } catch (error) {
      logger.warn(`Ollama API error: ${error}. Is Ollama running? Try: ollama serve`);
      return { testCases: [], insights: [], recommendations: [] };
    }
  }

  async analyzeFailure(testCase: TestCase, error: string): Promise<string> {
    try {
      const prompt = FAILURE_ANALYSIS_PROMPT
        .replace('{{TEST_NAME}}', testCase.name)
        .replace('{{TEST_STEPS}}', JSON.stringify(testCase.steps, null, 2))
        .replace('{{ERROR}}', error);

      return await this.chat(prompt);
    } catch {
      return 'Unable to analyze failure - Ollama service unavailable';
    }
  }

  async suggestFix(testCase: TestCase, error: string): Promise<string> {
    try {
      const prompt = FIX_SUGGESTION_PROMPT
        .replace('{{TEST_NAME}}', testCase.name)
        .replace('{{TEST_STEPS}}', JSON.stringify(testCase.steps, null, 2))
        .replace('{{ERROR}}', error);

      return await this.chat(prompt);
    } catch {
      return 'Unable to suggest fix - Ollama service unavailable';
    }
  }

  async generateCodeTests(codeAnalysis: string): Promise<string> {
    try {
      const prompt = CODE_TEST_GENERATION_PROMPT.replace('{{CODE_ANALYSIS}}', codeAnalysis);
      return await this.chat(
        prompt,
        'You are an expert software tester. Generate comprehensive test cases for the provided code. Output valid, runnable test code.'
      );
    } catch (error) {
      logger.warn(`Ollama code test generation failed: ${error}`);
      return '';
    }
  }

  private parseAISuggestions(content: string): AITestSuggestion {
    const result: AITestSuggestion = {
      testCases: [],
      insights: [],
      recommendations: []
    };

    try {
      // Extract JSON block
      const jsonMatch = content.match(/```json\n([\s\S]*?)\n```/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[1]);
        if (parsed.testCases) result.testCases = parsed.testCases;
        if (parsed.insights) result.insights = parsed.insights;
        if (parsed.recommendations) result.recommendations = parsed.recommendations;
      }

      // Try direct JSON parse
      if (result.testCases.length === 0) {
        try {
          const directParse = JSON.parse(content);
          if (directParse.testCases) result.testCases = directParse.testCases;
          if (directParse.insights) result.insights = directParse.insights;
          if (directParse.recommendations) result.recommendations = directParse.recommendations;
        } catch {
          // Not valid JSON
        }
      }

      // Extract text-based insights and recommendations
      if (result.insights.length === 0) {
        const insightMatch = content.match(/insights?:?\s*([\s\S]*?)(?=recommendations?:|$)/i);
        if (insightMatch) {
          const lines = insightMatch[1].split('\n').filter(l => l.trim().startsWith('-') || l.trim().startsWith('*') || l.trim().match(/^\d+\./));
          result.insights = lines.map(l => l.replace(/^[-*\d.]\s*/, '').trim()).filter(l => l);
        }
      }

      if (result.recommendations.length === 0) {
        const recMatch = content.match(/recommendations?:?\s*([\s\S]*?)$/i);
        if (recMatch) {
          const lines = recMatch[1].split('\n').filter(l => l.trim().startsWith('-') || l.trim().startsWith('*') || l.trim().match(/^\d+\./));
          result.recommendations = lines.map(l => l.replace(/^[-*\d.]\s*/, '').trim()).filter(l => l);
        }
      }
    } catch (error) {
      logger.debug(`Failed to parse AI suggestions: ${error}`);
    }

    return result;
  }

  // Check if Ollama is running and the model is available
  async checkHealth(): Promise<{ ok: boolean; error?: string }> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`);
      if (!response.ok) {
        return { ok: false, error: 'Ollama server not responding' };
      }

      const data = await response.json() as { models: Array<{ name: string }> };
      const models = data.models || [];
      const modelExists = models.some(m => m.name === this.model || m.name.startsWith(this.model));

      if (!modelExists) {
        return {
          ok: false,
          error: `Model "${this.model}" not found. Run: ollama pull ${this.model}`
        };
      }

      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: 'Cannot connect to Ollama. Is it running? Try: ollama serve'
      };
    }
  }
}

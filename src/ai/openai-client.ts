import OpenAI from 'openai';
import { BaseAIProvider } from './ai-provider.js';
import { PageAnalysis, AITestSuggestion, TestCase } from '../types/index.js';
import { getApiKey } from '../core/config.js';
import { logger } from '../utils/logger.js';
import { TEST_GENERATION_PROMPT, FAILURE_ANALYSIS_PROMPT, FIX_SUGGESTION_PROMPT } from './prompts.js';

export class OpenAIProvider extends BaseAIProvider {
  name = 'OpenAI';
  private client: OpenAI | null = null;

  private getClient(): OpenAI {
    if (!this.client) {
      const apiKey = getApiKey('openai');
      if (!apiKey) {
        throw new Error('OpenAI API key not found. Set OPENAI_API_KEY environment variable or run: autotest config --set-key openai <key>');
      }
      this.client = new OpenAI({ apiKey });
    }
    return this.client;
  }

  async generateTestSuggestions(pages: PageAnalysis[]): Promise<AITestSuggestion> {
    logger.info('Generating test suggestions with OpenAI GPT-4...');

    const pageSummary = this.buildPageSummary(pages);

    try {
      const response = await this.getClient().chat.completions.create({
        model: 'gpt-4-turbo-preview',
        max_tokens: 4096,
        messages: [
          {
            role: 'system',
            content: 'You are an expert QA engineer specializing in automated web testing. Generate comprehensive test cases based on the provided page analysis.'
          },
          {
            role: 'user',
            content: TEST_GENERATION_PROMPT.replace('{{PAGE_SUMMARY}}', pageSummary)
          }
        ]
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        throw new Error('Empty response from OpenAI');
      }

      return this.parseAISuggestions(content);
    } catch (error) {
      logger.warn(`OpenAI API error: ${error}. Using basic test generation.`);
      return { testCases: [], insights: [], recommendations: [] };
    }
  }

  async analyzeFailure(testCase: TestCase, error: string): Promise<string> {
    try {
      const prompt = FAILURE_ANALYSIS_PROMPT
        .replace('{{TEST_NAME}}', testCase.name)
        .replace('{{TEST_STEPS}}', JSON.stringify(testCase.steps, null, 2))
        .replace('{{ERROR}}', error);

      const response = await this.getClient().chat.completions.create({
        model: 'gpt-4-turbo-preview',
        max_tokens: 1024,
        messages: [{ role: 'user', content: prompt }]
      });

      return response.choices[0]?.message?.content || 'Unable to analyze failure';
    } catch {
      return 'Unable to analyze failure - AI service unavailable';
    }
  }

  async suggestFix(testCase: TestCase, error: string): Promise<string> {
    try {
      const prompt = FIX_SUGGESTION_PROMPT
        .replace('{{TEST_NAME}}', testCase.name)
        .replace('{{TEST_STEPS}}', JSON.stringify(testCase.steps, null, 2))
        .replace('{{ERROR}}', error);

      const response = await this.getClient().chat.completions.create({
        model: 'gpt-4-turbo-preview',
        max_tokens: 1024,
        messages: [{ role: 'user', content: prompt }]
      });

      return response.choices[0]?.message?.content || 'Unable to suggest fix';
    } catch {
      return 'Unable to suggest fix - AI service unavailable';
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
          const lines = insightMatch[1].split('\n').filter(l => l.trim().startsWith('-') || l.trim().startsWith('•') || l.trim().match(/^\d+\./));
          result.insights = lines.map(l => l.replace(/^[-•\d.]\s*/, '').trim()).filter(l => l);
        }
      }

      if (result.recommendations.length === 0) {
        const recMatch = content.match(/recommendations?:?\s*([\s\S]*?)$/i);
        if (recMatch) {
          const lines = recMatch[1].split('\n').filter(l => l.trim().startsWith('-') || l.trim().startsWith('•') || l.trim().match(/^\d+\./));
          result.recommendations = lines.map(l => l.replace(/^[-•\d.]\s*/, '').trim()).filter(l => l);
        }
      }
    } catch (error) {
      logger.debug(`Failed to parse AI suggestions: ${error}`);
    }

    return result;
  }
}

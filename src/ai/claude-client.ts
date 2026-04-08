import Anthropic from '@anthropic-ai/sdk';
import { BaseAIProvider } from './ai-provider.js';
import { PageAnalysis, AITestSuggestion, TestCase } from '../types/index.js';
import { getApiKey } from '../core/config.js';
import { logger } from '../utils/logger.js';
import { TEST_GENERATION_PROMPT, FAILURE_ANALYSIS_PROMPT, FIX_SUGGESTION_PROMPT } from './prompts.js';

export class ClaudeProvider extends BaseAIProvider {
  name = 'Claude';
  private client: Anthropic | null = null;

  private getClient(): Anthropic {
    if (!this.client) {
      const apiKey = getApiKey('claude');
      if (!apiKey) {
        throw new Error('Claude API key not found. Set ANTHROPIC_API_KEY environment variable or run: autotest config --set-key claude <key>');
      }
      this.client = new Anthropic({ apiKey });
    }
    return this.client;
  }

  async generateTestSuggestions(pages: PageAnalysis[]): Promise<AITestSuggestion> {
    logger.info('Generating test suggestions with Claude AI...');

    const pageSummary = this.buildPageSummary(pages);

    try {
      const response = await this.getClient().messages.create({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 4096,
        messages: [
          {
            role: 'user',
            content: TEST_GENERATION_PROMPT.replace('{{PAGE_SUMMARY}}', pageSummary)
          }
        ]
      });

      const content = response.content[0];
      if (content.type !== 'text') {
        throw new Error('Unexpected response type from Claude');
      }

      return this.parseAISuggestions(content.text);
    } catch (error) {
      logger.warn(`Claude API error: ${error}. Using basic test generation.`);
      return { testCases: [], insights: [], recommendations: [] };
    }
  }

  async analyzeFailure(testCase: TestCase, error: string): Promise<string> {
    try {
      const prompt = FAILURE_ANALYSIS_PROMPT
        .replace('{{TEST_NAME}}', testCase.name)
        .replace('{{TEST_STEPS}}', JSON.stringify(testCase.steps, null, 2))
        .replace('{{ERROR}}', error);

      const response = await this.getClient().messages.create({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 1024,
        messages: [{ role: 'user', content: prompt }]
      });

      const content = response.content[0];
      return content.type === 'text' ? content.text : 'Unable to analyze failure';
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

      const response = await this.getClient().messages.create({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 1024,
        messages: [{ role: 'user', content: prompt }]
      });

      const content = response.content[0];
      return content.type === 'text' ? content.text : 'Unable to suggest fix';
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

      // Extract insights from text if not in JSON
      if (result.insights.length === 0) {
        const insightMatch = content.match(/insights?:?\s*([\s\S]*?)(?=recommendations?:|$)/i);
        if (insightMatch) {
          const lines = insightMatch[1].split('\n').filter(l => l.trim().startsWith('-') || l.trim().startsWith('•'));
          result.insights = lines.map(l => l.replace(/^[-•]\s*/, '').trim());
        }
      }

      // Extract recommendations from text if not in JSON
      if (result.recommendations.length === 0) {
        const recMatch = content.match(/recommendations?:?\s*([\s\S]*?)$/i);
        if (recMatch) {
          const lines = recMatch[1].split('\n').filter(l => l.trim().startsWith('-') || l.trim().startsWith('•'));
          result.recommendations = lines.map(l => l.replace(/^[-•]\s*/, '').trim());
        }
      }
    } catch (error) {
      logger.debug(`Failed to parse AI suggestions: ${error}`);
    }

    return result;
  }
}

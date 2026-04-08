import { Config, PageAnalysis, TestCase, AITestSuggestion } from '../types/index.js';
import { Analyzer } from './analyzer.js';
import { TestSuggester } from '../ai/test-suggester.js';
import { logger } from '../utils/logger.js';

export class TestGenerator {
  private config: Config;
  private analyzer: Analyzer;
  private aiSuggester: TestSuggester;

  constructor(config: Config) {
    this.config = config;
    this.analyzer = new Analyzer();
    this.aiSuggester = new TestSuggester(config.aiProvider);
  }

  async generateTests(pages: PageAnalysis[]): Promise<TestCase[]> {
    logger.info('Generating test cases...');

    // Generate basic tests from static analysis
    const basicTests = this.analyzer.analyzePages(pages);
    logger.info(`Generated ${basicTests.length} tests from static analysis`);

    // Try to enhance with AI suggestions
    let aiSuggestions: AITestSuggestion = { testCases: [], insights: [], recommendations: [] };

    try {
      aiSuggestions = await this.aiSuggester.generateSuggestions(pages);

      if (aiSuggestions.testCases.length > 0) {
        logger.info(`AI suggested ${aiSuggestions.testCases.length} additional tests`);
      }

      if (aiSuggestions.insights.length > 0) {
        logger.section('AI Insights');
        aiSuggestions.insights.forEach(insight => {
          logger.info(`  - ${insight}`);
        });
      }

      if (aiSuggestions.recommendations.length > 0) {
        logger.section('AI Recommendations');
        aiSuggestions.recommendations.forEach(rec => {
          logger.info(`  - ${rec}`);
        });
      }
    } catch (error) {
      logger.warn(`AI test generation unavailable: ${error}`);
    }

    // Merge and deduplicate tests
    const allTests = this.analyzer.mergeWithAISuggestions(basicTests, aiSuggestions);

    // Filter tests based on config sections
    const filteredTests = this.filterTestsBySection(allTests);

    logger.success(`Generated ${filteredTests.length} total test cases`);

    return filteredTests;
  }

  private filterTestsBySection(tests: TestCase[]): TestCase[] {
    if (this.config.sections.length === 0) {
      return tests;
    }

    const categoryMap: Record<string, string[]> = {
      'buttons': ['functionality'],
      'forms': ['form-validation'],
      'toasts': ['toast'],
      'navigation': ['navigation'],
      'modals': ['ui']
    };

    const allowedCategories = new Set<string>();
    for (const section of this.config.sections) {
      const categories = categoryMap[section] || [section];
      categories.forEach(c => allowedCategories.add(c));
    }

    return tests.filter(test => allowedCategories.has(test.category));
  }

  async analyzeFailure(testCase: TestCase, error: string): Promise<string> {
    return await this.aiSuggester.analyzeFailure(testCase, error);
  }

  async suggestFix(testCase: TestCase, error: string): Promise<string> {
    return await this.aiSuggester.suggestFix(testCase, error);
  }
}

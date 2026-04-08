import { PageAnalysis, AITestSuggestion, TestCase } from '../types/index.js';

export interface AIProvider {
  name: string;
  generateTestSuggestions(pages: PageAnalysis[]): Promise<AITestSuggestion>;
  analyzeFailure(testCase: TestCase, error: string): Promise<string>;
  suggestFix(testCase: TestCase, error: string): Promise<string>;
}

export abstract class BaseAIProvider implements AIProvider {
  abstract name: string;

  abstract generateTestSuggestions(pages: PageAnalysis[]): Promise<AITestSuggestion>;
  abstract analyzeFailure(testCase: TestCase, error: string): Promise<string>;
  abstract suggestFix(testCase: TestCase, error: string): Promise<string>;

  protected buildPageSummary(pages: PageAnalysis[]): string {
    let summary = '';

    for (const page of pages) {
      summary += `\n## Page: ${page.title} (${page.url})\n`;

      // Summarize elements
      const buttons = page.elements.filter(e => e.type === 'button');
      const inputs = page.elements.filter(e => e.type === 'input');
      const links = page.elements.filter(e => e.type === 'link');

      if (buttons.length > 0) {
        summary += `\n### Buttons (${buttons.length}):\n`;
        buttons.slice(0, 10).forEach(b => {
          summary += `- "${b.text}" (${b.selector})\n`;
        });
      }

      if (page.forms.length > 0) {
        summary += `\n### Forms (${page.forms.length}):\n`;
        page.forms.forEach(f => {
          summary += `- Form with ${f.inputs.length} inputs\n`;
          f.inputs.forEach(i => {
            summary += `  - ${i.label || i.name}: ${i.type}${i.required ? ' (required)' : ''}\n`;
          });
        });
      }

      if (links.length > 0) {
        summary += `\n### Navigation Links (${links.length}):\n`;
        links.slice(0, 10).forEach(l => {
          summary += `- "${l.text}" -> ${l.attributes.href}\n`;
        });
      }
    }

    return summary;
  }

  protected parseTestCases(content: string): TestCase[] {
    const testCases: TestCase[] = [];

    try {
      // Try to parse JSON if present
      const jsonMatch = content.match(/```json\n([\s\S]*?)\n```/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[1]);
        if (Array.isArray(parsed)) {
          return parsed as TestCase[];
        }
      }

      // Try direct JSON parse
      const directParse = JSON.parse(content);
      if (Array.isArray(directParse)) {
        return directParse as TestCase[];
      }
    } catch {
      // JSON parsing failed, return empty
    }

    return testCases;
  }
}

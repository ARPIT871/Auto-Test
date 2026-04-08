import { writeFile, mkdir } from 'fs/promises';
import { join } from 'path';
import { TestReport, TestResult, Config } from '../types/index.js';
import { logger } from '../utils/logger.js';

export class JsonReporter {
  async generateReport(report: TestReport, outputDir: string): Promise<string> {
    await mkdir(outputDir, { recursive: true });

    const filename = `report_${Date.now()}.json`;
    const filepath = join(outputDir, filename);

    // Create a clean JSON structure
    const jsonReport = {
      meta: {
        url: report.url,
        timestamp: report.timestamp.toISOString(),
        duration: report.duration,
        generatedBy: 'AutoTest v1.0.0'
      },
      summary: {
        total: report.totalTests,
        passed: report.passed,
        failed: report.failed,
        skipped: report.skipped,
        passRate: report.passRate
      },
      sections: report.sections.map(section => ({
        name: section.name,
        category: section.category,
        total: section.total,
        passed: section.passed,
        failed: section.failed
      })),
      results: report.results.map(result => this.formatResult(result)),
      config: {
        depth: report.config.depth,
        aiProvider: report.config.aiProvider,
        sections: report.config.sections
      }
    };

    await writeFile(filepath, JSON.stringify(jsonReport, null, 2), 'utf-8');
    logger.success(`JSON report saved: ${filepath}`);

    return filepath;
  }

  private formatResult(result: TestResult): object {
    return {
      id: result.testCase.id,
      name: result.testCase.name,
      description: result.testCase.description,
      category: result.testCase.category,
      status: result.status,
      duration: result.duration,
      priority: result.testCase.priority,
      error: result.error || null,
      steps: result.steps.map(step => ({
        action: step.step.action,
        selector: step.step.selector || null,
        value: step.step.value || null,
        description: step.step.description,
        status: step.status,
        duration: step.duration,
        error: step.error || null
      })),
      screenshots: result.screenshots,
      timestamp: result.timestamp.toISOString()
    };
  }

  async generateSummaryReport(reports: TestReport[], outputDir: string): Promise<string> {
    await mkdir(outputDir, { recursive: true });

    const filename = 'summary.json';
    const filepath = join(outputDir, filename);

    const summary = {
      totalRuns: reports.length,
      aggregated: {
        totalTests: reports.reduce((sum, r) => sum + r.totalTests, 0),
        totalPassed: reports.reduce((sum, r) => sum + r.passed, 0),
        totalFailed: reports.reduce((sum, r) => sum + r.failed, 0),
        averagePassRate: reports.reduce((sum, r) => sum + r.passRate, 0) / reports.length
      },
      runs: reports.map(report => ({
        url: report.url,
        timestamp: report.timestamp.toISOString(),
        total: report.totalTests,
        passed: report.passed,
        failed: report.failed,
        passRate: report.passRate
      }))
    };

    await writeFile(filepath, JSON.stringify(summary, null, 2), 'utf-8');
    logger.success(`Summary report saved: ${filepath}`);

    return filepath;
  }

  async loadReport(filepath: string): Promise<object | null> {
    try {
      const { readFile } = await import('fs/promises');
      const content = await readFile(filepath, 'utf-8');
      return JSON.parse(content);
    } catch {
      logger.error(`Failed to load report: ${filepath}`);
      return null;
    }
  }
}

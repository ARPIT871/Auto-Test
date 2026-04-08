import chalk from 'chalk';
import Table from 'cli-table3';
import { TestReport, TestResult, SectionReport } from '../types/index.js';

export class ConsoleReporter {
  generateReport(report: TestReport): void {
    this.printHeader(report);
    this.printSummary(report);
    this.printSectionResults(report.sections);
    this.printFailedTests(report.results);
    this.printFooter(report);
  }

  private printHeader(report: TestReport): void {
    console.error('\n');
    console.error(chalk.cyan('╔' + '═'.repeat(70) + '╗'));
    console.error(chalk.cyan('║') + chalk.bold.white('                         AUTOTEST REPORT                              ') + chalk.cyan('║'));
    console.error(chalk.cyan('║') + chalk.gray(`                         ${report.url}`.padEnd(70).substring(0, 70)) + chalk.cyan('║'));
    console.error(chalk.cyan('╠' + '═'.repeat(70) + '╣'));
  }

  private printSummary(report: TestReport): void {
    const passRate = report.passRate.toFixed(1);
    const passColor = report.passRate >= 90 ? chalk.green : report.passRate >= 70 ? chalk.yellow : chalk.red;

    console.error(chalk.cyan('║') + '  ' + chalk.bold('Summary:') + ' '.repeat(60) + chalk.cyan('║'));
    console.error(chalk.cyan('║') + `    Total Tests: ${chalk.bold(report.totalTests.toString().padStart(4))}  │  ` +
      `${chalk.green('Passed')}: ${chalk.bold(report.passed.toString().padStart(4))}  │  ` +
      `${chalk.red('Failed')}: ${chalk.bold(report.failed.toString().padStart(4))}  │  ` +
      `${passColor(passRate + '% Pass')}`.padEnd(40) + chalk.cyan('║'));
    console.error(chalk.cyan('║') + `    Duration: ${(report.duration / 1000).toFixed(2)}s`.padEnd(68) + chalk.cyan('║'));
    console.error(chalk.cyan('╠' + '═'.repeat(70) + '╣'));
  }

  private printSectionResults(sections: SectionReport[]): void {
    if (sections.length === 0) return;

    for (const section of sections) {
      const icon = section.failed === 0 ? chalk.green('✓') : chalk.red('✗');
      const stats = `[${chalk.green(section.passed)}/${section.total}]`;

      console.error(chalk.cyan('║') + '  ' + chalk.bold(section.name.toUpperCase()) + ' ' + stats + ' '.repeat(50 - section.name.length) + chalk.cyan('║'));

      for (const result of section.results) {
        const statusIcon = result.status === 'passed' ? chalk.green('✓') :
                          result.status === 'failed' ? chalk.red('✗') :
                          chalk.yellow('○');
        const testName = result.testCase.name.substring(0, 58);
        console.error(chalk.cyan('║') + `    ${statusIcon} ${testName}`.padEnd(69) + chalk.cyan('║'));

        if (result.status === 'failed' && result.error) {
          const errorMsg = `      ${chalk.red('→')} ${result.error.substring(0, 55)}`;
          console.error(chalk.cyan('║') + errorMsg.padEnd(80).substring(0, 69) + chalk.cyan('║'));
        }
      }

      console.error(chalk.cyan('║') + ' '.repeat(70) + chalk.cyan('║'));
    }
  }

  private printFailedTests(results: TestResult[]): void {
    const failed = results.filter(r => r.status === 'failed');
    if (failed.length === 0) return;

    console.error(chalk.cyan('╠' + '═'.repeat(70) + '╣'));
    console.error(chalk.cyan('║') + chalk.red.bold('  FAILED TESTS DETAILS') + ' '.repeat(47) + chalk.cyan('║'));
    console.error(chalk.cyan('╠' + '─'.repeat(70) + '╣'));

    for (const result of failed) {
      console.error(chalk.cyan('║') + chalk.red(`  ✗ ${result.testCase.name.substring(0, 64)}`) + chalk.cyan('║'));
      if (result.error) {
        const errorLines = this.wrapText(result.error, 62);
        for (const line of errorLines) {
          console.error(chalk.cyan('║') + chalk.gray(`      ${line}`.padEnd(69)) + chalk.cyan('║'));
        }
      }
      console.error(chalk.cyan('║') + ' '.repeat(70) + chalk.cyan('║'));
    }
  }

  private printFooter(report: TestReport): void {
    console.error(chalk.cyan('╠' + '═'.repeat(70) + '╣'));
    const timestamp = new Date(report.timestamp).toLocaleString();
    console.error(chalk.cyan('║') + chalk.gray(`  Generated: ${timestamp}`.padEnd(69)) + chalk.cyan('║'));
    console.error(chalk.cyan('║') + chalk.gray(`  Report saved to: ${report.config.outputDir}`.padEnd(69)) + chalk.cyan('║'));
    console.error(chalk.cyan('╚' + '═'.repeat(70) + '╝'));
    console.error('\n');
  }

  private wrapText(text: string, maxWidth: number): string[] {
    const words = text.split(' ');
    const lines: string[] = [];
    let currentLine = '';

    for (const word of words) {
      if ((currentLine + ' ' + word).length > maxWidth) {
        if (currentLine) lines.push(currentLine);
        currentLine = word;
      } else {
        currentLine = currentLine ? currentLine + ' ' + word : word;
      }
    }

    if (currentLine) lines.push(currentLine);
    return lines;
  }

  printTable(results: TestResult[]): void {
    const table = new Table({
      head: [
        chalk.cyan('Status'),
        chalk.cyan('Test Name'),
        chalk.cyan('Duration'),
        chalk.cyan('Category')
      ],
      colWidths: [10, 45, 12, 18]
    });

    for (const result of results) {
      const status = result.status === 'passed' ? chalk.green('✓ PASS') :
                    result.status === 'failed' ? chalk.red('✗ FAIL') :
                    chalk.yellow('○ SKIP');

      table.push([
        status,
        result.testCase.name.substring(0, 42),
        `${result.duration}ms`,
        result.testCase.category
      ]);
    }

    console.error(table.toString());
  }
}

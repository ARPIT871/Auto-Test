import { writeFile, mkdir, readFile, copyFile } from 'fs/promises';
import { join, basename } from 'path';
import { TestReport, TestResult, SectionReport } from '../types/index.js';
import { logger } from '../utils/logger.js';

export class HtmlReporter {
  async generateReport(report: TestReport, outputDir: string): Promise<string> {
    await mkdir(outputDir, { recursive: true });

    const filename = `report_${Date.now()}.html`;
    const filepath = join(outputDir, filename);

    const html = this.buildHtml(report, outputDir);
    await writeFile(filepath, html, 'utf-8');

    logger.success(`HTML report saved: ${filepath}`);
    return filepath;
  }

  private buildHtml(report: TestReport, outputDir: string): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>AutoTest Report - ${report.url}</title>
  <style>
    ${this.getStyles()}
  </style>
</head>
<body>
  <div class="container">
    ${this.buildHeader(report)}
    ${this.buildSummaryCards(report)}
    ${this.buildProgressBar(report)}
    ${this.buildSectionTabs(report.sections)}
    ${this.buildSectionContents(report.sections, outputDir)}
    ${this.buildFooter(report)}
  </div>

  <!-- Lightbox for full-size screenshots -->
  <div class="lightbox" id="lightbox" onclick="closeLightbox()">
    <span class="lightbox-close">&times;</span>
    <img id="lightbox-img" src="" alt="Full size screenshot">
  </div>

  <script>
    ${this.getScripts()}
  </script>
</body>
</html>`;
  }

  private getStyles(): string {
    return `
      :root {
        --success: #22c55e;
        --success-bg: #dcfce7;
        --error: #ef4444;
        --error-bg: #fee2e2;
        --warning: #f59e0b;
        --warning-bg: #fef3c7;
        --info: #3b82f6;
        --info-bg: #dbeafe;
        --gray-50: #f9fafb;
        --gray-100: #f3f4f6;
        --gray-200: #e5e7eb;
        --gray-300: #d1d5db;
        --gray-400: #9ca3af;
        --gray-500: #6b7280;
        --gray-600: #4b5563;
        --gray-700: #374151;
        --gray-800: #1f2937;
        --gray-900: #111827;
      }

      * { box-sizing: border-box; margin: 0; padding: 0; }

      body {
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif;
        background: var(--gray-100);
        color: var(--gray-800);
        line-height: 1.6;
      }

      .container {
        max-width: 1400px;
        margin: 0 auto;
        padding: 2rem;
      }

      /* Header */
      .header {
        background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 50%, #a855f7 100%);
        border-radius: 20px;
        padding: 3rem;
        color: white;
        margin-bottom: 2rem;
        box-shadow: 0 20px 40px rgba(99, 102, 241, 0.3);
      }

      .header-content {
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 2rem;
      }

      .header h1 {
        font-size: 2.5rem;
        font-weight: 700;
        margin-bottom: 0.5rem;
      }

      .header .url {
        font-size: 1.1rem;
        opacity: 0.9;
        word-break: break-all;
      }

      .header .meta {
        display: flex;
        gap: 2rem;
        margin-top: 1rem;
        font-size: 0.9rem;
        opacity: 0.8;
      }

      .big-score {
        text-align: center;
      }

      .big-score .percentage {
        font-size: 4rem;
        font-weight: 800;
        line-height: 1;
      }

      .big-score .label {
        font-size: 1rem;
        opacity: 0.9;
        margin-top: 0.5rem;
      }

      /* Summary Cards */
      .summary-cards {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
        gap: 1.5rem;
        margin-bottom: 2rem;
      }

      .summary-card {
        background: white;
        border-radius: 16px;
        padding: 1.5rem;
        box-shadow: 0 4px 6px rgba(0, 0, 0, 0.05);
        border-left: 4px solid var(--info);
      }

      .summary-card.success { border-left-color: var(--success); }
      .summary-card.error { border-left-color: var(--error); }
      .summary-card.warning { border-left-color: var(--warning); }

      .summary-card .icon {
        width: 48px;
        height: 48px;
        border-radius: 12px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 1.5rem;
        margin-bottom: 1rem;
      }

      .summary-card.success .icon { background: var(--success-bg); }
      .summary-card.error .icon { background: var(--error-bg); }
      .summary-card.info .icon { background: var(--info-bg); }

      .summary-card .value {
        font-size: 2.5rem;
        font-weight: 700;
        color: var(--gray-900);
      }

      .summary-card .label {
        color: var(--gray-500);
        font-size: 0.9rem;
        margin-top: 0.25rem;
      }

      /* Progress Bar */
      .progress-section {
        background: white;
        border-radius: 16px;
        padding: 1.5rem;
        margin-bottom: 2rem;
        box-shadow: 0 4px 6px rgba(0, 0, 0, 0.05);
      }

      .progress-header {
        display: flex;
        justify-content: space-between;
        margin-bottom: 1rem;
      }

      .progress-bar {
        height: 24px;
        background: var(--gray-200);
        border-radius: 12px;
        overflow: hidden;
        display: flex;
      }

      .progress-bar .segment {
        height: 100%;
        transition: width 0.5s ease;
      }

      .progress-bar .passed { background: var(--success); }
      .progress-bar .failed { background: var(--error); }
      .progress-bar .skipped { background: var(--warning); }

      .progress-legend {
        display: flex;
        gap: 2rem;
        margin-top: 1rem;
        justify-content: center;
      }

      .legend-item {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        font-size: 0.9rem;
        color: var(--gray-600);
      }

      .legend-dot {
        width: 12px;
        height: 12px;
        border-radius: 50%;
      }

      .legend-dot.passed { background: var(--success); }
      .legend-dot.failed { background: var(--error); }
      .legend-dot.skipped { background: var(--warning); }

      /* Section Tabs */
      .section-tabs {
        display: flex;
        gap: 0.5rem;
        margin-bottom: 1.5rem;
        flex-wrap: wrap;
      }

      .section-tab {
        padding: 0.75rem 1.5rem;
        background: white;
        border: 2px solid var(--gray-200);
        border-radius: 10px;
        cursor: pointer;
        font-weight: 500;
        transition: all 0.2s;
        display: flex;
        align-items: center;
        gap: 0.75rem;
      }

      .section-tab:hover {
        border-color: var(--info);
        background: var(--info-bg);
      }

      .section-tab.active {
        background: var(--info);
        border-color: var(--info);
        color: white;
      }

      .section-tab .count {
        background: var(--gray-200);
        padding: 0.25rem 0.5rem;
        border-radius: 6px;
        font-size: 0.8rem;
      }

      .section-tab.active .count {
        background: rgba(255,255,255,0.2);
      }

      .tab-status {
        width: 8px;
        height: 8px;
        border-radius: 50%;
      }

      .tab-status.all-pass { background: var(--success); }
      .tab-status.has-fail { background: var(--error); }

      /* Section Content */
      .section-content {
        display: none;
      }

      .section-content.active {
        display: block;
      }

      .section-header {
        background: white;
        border-radius: 16px 16px 0 0;
        padding: 1.5rem;
        border-bottom: 1px solid var(--gray-200);
      }

      .section-header h2 {
        font-size: 1.5rem;
        margin-bottom: 0.5rem;
      }

      .section-stats {
        display: flex;
        gap: 1.5rem;
        color: var(--gray-500);
        font-size: 0.9rem;
      }

      .section-stats .stat {
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }

      /* Test Cards */
      .test-list {
        background: white;
        border-radius: 0 0 16px 16px;
      }

      .test-card {
        border-bottom: 1px solid var(--gray-100);
        padding: 1.5rem;
        cursor: pointer;
        transition: background 0.2s;
      }

      .test-card:hover {
        background: var(--gray-50);
      }

      .test-card:last-child {
        border-bottom: none;
        border-radius: 0 0 16px 16px;
      }

      .test-card-header {
        display: flex;
        align-items: flex-start;
        gap: 1rem;
      }

      .test-status-icon {
        width: 40px;
        height: 40px;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 1.25rem;
        flex-shrink: 0;
      }

      .test-status-icon.passed {
        background: var(--success-bg);
        color: var(--success);
      }

      .test-status-icon.failed {
        background: var(--error-bg);
        color: var(--error);
      }

      .test-info {
        flex: 1;
      }

      .test-name {
        font-weight: 600;
        font-size: 1.1rem;
        color: var(--gray-800);
        margin-bottom: 0.25rem;
      }

      .test-description {
        color: var(--gray-500);
        font-size: 0.9rem;
      }

      .test-meta {
        display: flex;
        gap: 1rem;
        margin-top: 0.5rem;
        font-size: 0.85rem;
        color: var(--gray-400);
      }

      .test-duration {
        display: flex;
        align-items: center;
        gap: 0.25rem;
      }

      /* Test Details (Expanded) */
      .test-details {
        display: none;
        margin-top: 1.5rem;
        padding-top: 1.5rem;
        border-top: 1px solid var(--gray-200);
      }

      .test-card.expanded .test-details {
        display: block;
      }

      .test-card.expanded {
        background: var(--gray-50);
      }

      /* Element Info */
      .element-info {
        background: white;
        border: 1px solid var(--gray-200);
        border-radius: 12px;
        padding: 1rem;
        margin-bottom: 1.5rem;
      }

      .element-info h4 {
        font-size: 0.9rem;
        color: var(--gray-500);
        margin-bottom: 0.75rem;
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }

      .element-badge {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        background: var(--info-bg);
        color: var(--info);
        padding: 0.5rem 1rem;
        border-radius: 8px;
        font-weight: 500;
      }

      .selector-code {
        background: var(--gray-800);
        color: #22d3ee;
        padding: 0.75rem 1rem;
        border-radius: 8px;
        font-family: 'Monaco', 'Menlo', monospace;
        font-size: 0.85rem;
        margin-top: 0.75rem;
        overflow-x: auto;
      }

      /* Steps */
      .steps-section h4 {
        font-size: 0.9rem;
        color: var(--gray-500);
        margin-bottom: 1rem;
      }

      .step-list {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
      }

      .step-item {
        display: flex;
        align-items: flex-start;
        gap: 1rem;
        padding: 1rem;
        background: white;
        border: 1px solid var(--gray-200);
        border-radius: 10px;
      }

      .step-number {
        width: 28px;
        height: 28px;
        border-radius: 50%;
        background: var(--gray-200);
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 600;
        font-size: 0.85rem;
        color: var(--gray-600);
        flex-shrink: 0;
      }

      .step-item.passed .step-number {
        background: var(--success-bg);
        color: var(--success);
      }

      .step-item.failed .step-number {
        background: var(--error-bg);
        color: var(--error);
      }

      .step-content {
        flex: 1;
      }

      .step-action {
        font-weight: 600;
        color: var(--gray-800);
        margin-bottom: 0.25rem;
      }

      .step-action .action-type {
        display: inline-block;
        padding: 0.15rem 0.5rem;
        background: var(--info-bg);
        color: var(--info);
        border-radius: 4px;
        font-size: 0.75rem;
        margin-right: 0.5rem;
        text-transform: uppercase;
        font-weight: 700;
      }

      .step-selector {
        font-family: 'Monaco', 'Menlo', monospace;
        font-size: 0.8rem;
        color: var(--gray-500);
        background: var(--gray-100);
        padding: 0.25rem 0.5rem;
        border-radius: 4px;
        display: inline-block;
        margin-top: 0.25rem;
      }

      .step-error {
        background: var(--error-bg);
        color: var(--error);
        padding: 0.75rem;
        border-radius: 6px;
        margin-top: 0.5rem;
        font-size: 0.85rem;
      }

      .step-duration {
        font-size: 0.8rem;
        color: var(--gray-400);
        margin-top: 0.25rem;
      }

      /* Step Screenshot (inline with step) */
      .step-screenshot {
        margin-top: 0.75rem;
        border: 2px solid var(--info);
        border-radius: 10px;
        overflow: hidden;
        max-width: 400px;
      }

      .step-screenshot img {
        width: 100%;
        height: auto;
        display: block;
        cursor: pointer;
        transition: transform 0.2s;
      }

      .step-screenshot img:hover {
        transform: scale(1.02);
      }

      .screenshot-caption {
        padding: 0.5rem 0.75rem;
        background: var(--info-bg);
        font-size: 0.8rem;
        color: var(--info);
        font-weight: 500;
      }

      .step-item.failed .step-screenshot {
        border-color: var(--error);
      }

      .step-item.failed .screenshot-caption {
        background: var(--error-bg);
        color: var(--error);
      }

      /* Screenshot Section (at bottom) */
      .screenshot-section {
        margin-top: 1.5rem;
      }

      .screenshot-section h4 {
        font-size: 0.9rem;
        color: var(--gray-500);
        margin-bottom: 1rem;
      }

      .screenshot-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
        gap: 1rem;
      }

      .screenshot-item {
        border: 1px solid var(--gray-200);
        border-radius: 12px;
        overflow: hidden;
      }

      .screenshot-item img {
        width: 100%;
        height: auto;
        display: block;
        cursor: pointer;
      }

      .screenshot-label {
        padding: 0.75rem;
        background: var(--gray-50);
        font-size: 0.85rem;
        color: var(--gray-600);
      }

      /* Lightbox */
      .lightbox {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background: rgba(0, 0, 0, 0.9);
        display: none;
        align-items: center;
        justify-content: center;
        z-index: 9999;
        cursor: pointer;
      }

      .lightbox.active {
        display: flex;
      }

      .lightbox img {
        max-width: 95%;
        max-height: 95%;
        border-radius: 8px;
        box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
      }

      .lightbox-close {
        position: absolute;
        top: 20px;
        right: 30px;
        color: white;
        font-size: 2rem;
        cursor: pointer;
        opacity: 0.8;
      }

      .lightbox-close:hover {
        opacity: 1;
      }

      /* Error Box */
      .error-box {
        background: var(--error-bg);
        border: 1px solid var(--error);
        border-radius: 12px;
        padding: 1rem;
        margin-top: 1rem;
      }

      .error-box h5 {
        color: var(--error);
        margin-bottom: 0.5rem;
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }

      .error-box pre {
        background: white;
        padding: 1rem;
        border-radius: 8px;
        overflow-x: auto;
        font-size: 0.85rem;
        color: var(--gray-700);
      }

      /* Footer */
      .footer {
        text-align: center;
        padding: 2rem;
        color: var(--gray-500);
        font-size: 0.9rem;
      }

      .footer a {
        color: var(--info);
        text-decoration: none;
      }

      /* Expand Arrow */
      .expand-arrow {
        color: var(--gray-400);
        font-size: 1.25rem;
        transition: transform 0.2s;
      }

      .test-card.expanded .expand-arrow {
        transform: rotate(180deg);
      }

      /* Responsive */
      @media (max-width: 768px) {
        .container { padding: 1rem; }
        .header { padding: 1.5rem; }
        .header h1 { font-size: 1.75rem; }
        .big-score .percentage { font-size: 3rem; }
        .summary-cards { grid-template-columns: repeat(2, 1fr); }
        .section-tabs { flex-direction: column; }
        .section-tab { justify-content: space-between; }
      }
    `;
  }

  private buildHeader(report: TestReport): string {
    const timestamp = new Date(report.timestamp).toLocaleString();
    const duration = (report.duration / 1000).toFixed(1);

    return `
      <header class="header">
        <div class="header-content">
          <div>
            <h1>AutoTest Report</h1>
            <div class="url">${report.url}</div>
            <div class="meta">
              <span>📅 ${timestamp}</span>
              <span>⏱️ ${duration}s</span>
              <span>📄 ${report.sections.length} sections</span>
            </div>
          </div>
          <div class="big-score">
            <div class="percentage">${report.passRate.toFixed(0)}%</div>
            <div class="label">Pass Rate</div>
          </div>
        </div>
      </header>
    `;
  }

  private buildSummaryCards(report: TestReport): string {
    return `
      <div class="summary-cards">
        <div class="summary-card info">
          <div class="icon">📋</div>
          <div class="value">${report.totalTests}</div>
          <div class="label">Total Tests</div>
        </div>
        <div class="summary-card success">
          <div class="icon">✅</div>
          <div class="value">${report.passed}</div>
          <div class="label">Passed</div>
        </div>
        <div class="summary-card error">
          <div class="icon">❌</div>
          <div class="value">${report.failed}</div>
          <div class="label">Failed</div>
        </div>
        <div class="summary-card warning">
          <div class="icon">⏭️</div>
          <div class="value">${report.skipped}</div>
          <div class="label">Skipped</div>
        </div>
      </div>
    `;
  }

  private buildProgressBar(report: TestReport): string {
    const passedPercent = report.totalTests > 0 ? (report.passed / report.totalTests * 100) : 0;
    const failedPercent = report.totalTests > 0 ? (report.failed / report.totalTests * 100) : 0;
    const skippedPercent = report.totalTests > 0 ? (report.skipped / report.totalTests * 100) : 0;

    return `
      <div class="progress-section">
        <div class="progress-header">
          <strong>Test Results Distribution</strong>
          <span>${report.passed} of ${report.totalTests} tests passed</span>
        </div>
        <div class="progress-bar">
          <div class="segment passed" style="width: ${passedPercent}%"></div>
          <div class="segment failed" style="width: ${failedPercent}%"></div>
          <div class="segment skipped" style="width: ${skippedPercent}%"></div>
        </div>
        <div class="progress-legend">
          <div class="legend-item">
            <div class="legend-dot passed"></div>
            <span>Passed (${report.passed})</span>
          </div>
          <div class="legend-item">
            <div class="legend-dot failed"></div>
            <span>Failed (${report.failed})</span>
          </div>
          <div class="legend-item">
            <div class="legend-dot skipped"></div>
            <span>Skipped (${report.skipped})</span>
          </div>
        </div>
      </div>
    `;
  }

  private buildSectionTabs(sections: SectionReport[]): string {
    return `
      <div class="section-tabs">
        ${sections.map((section, i) => `
          <div class="section-tab ${i === 0 ? 'active' : ''}" onclick="showSection(${i})">
            <div class="tab-status ${section.failed === 0 ? 'all-pass' : 'has-fail'}"></div>
            <span>${this.getSectionIcon(section.category)} ${section.name}</span>
            <span class="count">${section.passed}/${section.total}</span>
          </div>
        `).join('')}
      </div>
    `;
  }

  private getSectionIcon(category: string): string {
    const icons: Record<string, string> = {
      'functionality': '🔘',
      'form-validation': '📝',
      'navigation': '🔗',
      'ui': '🖼️',
      'toast': '💬'
    };
    return icons[category] || '📦';
  }

  private buildSectionContents(sections: SectionReport[], outputDir: string): string {
    return sections.map((section, i) => `
      <div class="section-content ${i === 0 ? 'active' : ''}" id="section-${i}">
        <div class="section-header">
          <h2>${this.getSectionIcon(section.category)} ${section.name}</h2>
          <div class="section-stats">
            <div class="stat">✅ ${section.passed} passed</div>
            <div class="stat">❌ ${section.failed} failed</div>
            <div class="stat">📊 ${((section.passed / section.total) * 100).toFixed(0)}% success</div>
          </div>
        </div>
        <div class="test-list">
          ${section.results.map((result, j) => this.buildTestCard(result, i, j, outputDir)).join('')}
        </div>
      </div>
    `).join('');
  }

  private buildTestCard(result: TestResult, sectionIndex: number, testIndex: number, outputDir: string): string {
    const statusIcon = result.status === 'passed' ? '✓' : '✗';
    const duration = result.duration;
    const element = result.testCase.element;

    return `
      <div class="test-card" onclick="toggleTest(this)">
        <div class="test-card-header">
          <div class="test-status-icon ${result.status}">${statusIcon}</div>
          <div class="test-info">
            <div class="test-name">${this.escapeHtml(result.testCase.name)}</div>
            <div class="test-description">${this.escapeHtml(result.testCase.description)}</div>
            <div class="test-meta">
              <span class="test-duration">⏱️ ${duration}ms</span>
              <span>📂 ${result.testCase.category}</span>
            </div>
          </div>
          <div class="expand-arrow">▼</div>
        </div>

        <div class="test-details">
          ${element ? `
            <div class="element-info">
              <h4>🎯 Element Tested</h4>
              <div class="element-badge">
                <span>${element.type.toUpperCase()}</span>
                <span>${this.escapeHtml(element.text || 'No text')}</span>
              </div>
              <div class="selector-code">${this.escapeHtml(element.selector)}</div>
            </div>
          ` : ''}

          <div class="steps-section">
            <h4>📋 Test Steps</h4>
            <div class="step-list">
              ${result.steps.map((step, i) => `
                <div class="step-item ${step.status}">
                  <div class="step-number">${i + 1}</div>
                  <div class="step-content">
                    <div class="step-action">
                      <span class="action-type">${step.step.action}</span>
                      ${this.escapeHtml(step.step.description)}
                    </div>
                    ${step.step.selector ? `<div class="step-selector">Selector: ${this.escapeHtml(step.step.selector)}</div>` : ''}
                    ${step.step.value ? `<div class="step-selector">Value: "${this.escapeHtml(step.step.value)}"</div>` : ''}
                    <div class="step-duration">⏱️ ${step.duration}ms</div>
                    ${step.error ? `<div class="step-error">❌ ${this.escapeHtml(step.error)}</div>` : ''}
                    ${step.screenshot ? `
                      <div class="step-screenshot">
                        <img src="file:///${step.screenshot.replace(/\\/g, '/')}" alt="Step ${i + 1} screenshot" onclick="openLightbox(this.src)">
                        <div class="screenshot-caption">📸 After ${step.step.action} action${step.status === 'failed' ? ' (FAILED)' : ''}</div>
                      </div>
                    ` : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          ${result.error ? `
            <div class="error-box">
              <h5>❌ Error Details</h5>
              <pre>${this.escapeHtml(result.error)}</pre>
            </div>
          ` : ''}

          ${result.screenshots.length > 0 ? `
            <div class="screenshot-section">
              <h4>📸 Screenshots</h4>
              <div class="screenshot-grid">
                ${result.screenshots.map((screenshot, i) => `
                  <div class="screenshot-item">
                    <img src="file:///${screenshot.replace(/\\/g, '/')}" alt="Screenshot ${i + 1}" onerror="this.parentElement.style.display='none'">
                    <div class="screenshot-label">Screenshot ${i + 1}</div>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  private buildFooter(report: TestReport): string {
    return `
      <footer class="footer">
        <p>Generated by <strong>AutoTest</strong> - AI-Powered Web Application Testing</p>
        <p>AI Provider: ${report.config.aiProvider} | Crawl Depth: ${report.config.depth} | Sections: ${report.config.sections.join(', ')}</p>
      </footer>
    `;
  }

  private getScripts(): string {
    return `
      function showSection(index) {
        // Hide all sections
        document.querySelectorAll('.section-content').forEach(el => el.classList.remove('active'));
        document.querySelectorAll('.section-tab').forEach(el => el.classList.remove('active'));

        // Show selected section
        document.getElementById('section-' + index).classList.add('active');
        document.querySelectorAll('.section-tab')[index].classList.add('active');
      }

      function toggleTest(card) {
        // Don't toggle if clicking on a screenshot
        if (event.target.tagName === 'IMG') return;
        card.classList.toggle('expanded');
      }

      // Lightbox functions
      function openLightbox(src) {
        event.stopPropagation();
        document.getElementById('lightbox-img').src = src;
        document.getElementById('lightbox').classList.add('active');
      }

      function closeLightbox() {
        document.getElementById('lightbox').classList.remove('active');
      }

      // Close lightbox on Escape key
      document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') closeLightbox();
      });

      // Auto-expand failed tests
      document.addEventListener('DOMContentLoaded', function() {
        document.querySelectorAll('.test-card').forEach(card => {
          if (card.querySelector('.test-status-icon.failed')) {
            card.classList.add('expanded');
          }
        });
      });
    `;
  }

  private escapeHtml(text: string): string {
    if (!text) return '';
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
}

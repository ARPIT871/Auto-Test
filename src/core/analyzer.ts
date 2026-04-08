import { PageAnalysis, DetectedElement, TestCase, TestCategory, AITestSuggestion } from '../types/index.js';
import { logger } from '../utils/logger.js';

export class Analyzer {
  /**
   * Analyze crawl results and generate test cases without AI
   * This provides basic test generation that can be enhanced with AI
   */
  analyzePages(pages: PageAnalysis[]): TestCase[] {
    const testCases: TestCase[] = [];
    let testId = 1;

    for (const page of pages) {
      // Generate button tests
      const buttons = page.elements.filter(el => el.type === 'button');
      for (const button of buttons) {
        const test = this.generateButtonTest(button, testId++);
        if (test) testCases.push(test);
      }

      // Generate form tests
      for (const form of page.forms) {
        const formTests = this.generateFormTests(form, page.url, testId);
        testCases.push(...formTests);
        testId += formTests.length;
      }

      // Generate input tests
      const inputs = page.elements.filter(el => el.type === 'input');
      for (const input of inputs) {
        const test = this.generateInputTest(input, testId++);
        if (test) testCases.push(test);
      }

      // Generate link tests
      const links = page.elements.filter(el => el.type === 'link');
      for (const link of links) {
        const test = this.generateLinkTest(link, testId++);
        if (test) testCases.push(test);
      }

      // Generate modal tests
      const modalTriggers = page.elements.filter(el => el.attributes.isModalTrigger === 'true');
      for (const trigger of modalTriggers) {
        const test = this.generateModalTest(trigger, testId++);
        if (test) testCases.push(test);
      }
    }

    logger.info(`Generated ${testCases.length} test cases from analysis`);
    return testCases;
  }

  private generateButtonTest(button: DetectedElement, id: number): TestCase | null {
    if (!button.isVisible || !button.isEnabled) return null;

    const buttonText = button.text || 'Unnamed button';
    const isSubmit = button.attributes.type === 'submit';
    const isModalTrigger = button.attributes.isModalTrigger === 'true';

    return {
      id: `test_${id}`,
      name: `Button: "${buttonText}" should be clickable`,
      description: `Verify that the "${buttonText}" button responds to clicks`,
      category: 'functionality' as TestCategory,
      element: button,
      steps: [
        {
          action: 'navigate',
          value: button.pageUrl,
          description: `Navigate to ${button.pageUrl}`
        },
        {
          action: 'waitForSelector',
          selector: button.selector,
          description: `Wait for button "${buttonText}" to be visible`
        },
        {
          action: 'click',
          selector: button.selector,
          description: `Click the "${buttonText}" button`
        },
        ...(isModalTrigger ? [{
          action: 'waitForSelector' as const,
          selector: '[role="dialog"], .modal, .MuiDialog-root',
          description: 'Wait for modal to appear'
        }] : [])
      ],
      expectedResult: isModalTrigger
        ? 'Modal should open'
        : 'Button should respond to click without errors',
      priority: isSubmit ? 1 : 2
    };
  }

  private generateFormTests(form: any, pageUrl: string, startId: number): TestCase[] {
    const tests: TestCase[] = [];

    if (form.inputs.length === 0) return tests;

    // Test 1: Form can be filled (only text-like inputs)
    const fillableInputs = form.inputs.filter((input: any) => {
      const type = input.type?.toLowerCase() || 'text';
      return !['checkbox', 'radio', 'select', 'button', 'submit', 'reset', 'hidden'].includes(type);
    });

    if (fillableInputs.length > 0) {
      tests.push({
        id: `test_${startId}`,
        name: `Form: Text fields can be filled`,
        description: 'Verify that text form fields accept input',
        category: 'form-validation' as TestCategory,
        steps: [
          {
            action: 'navigate',
            value: pageUrl,
            description: `Navigate to ${pageUrl}`
          },
          ...fillableInputs.map((input: any) => ({
            action: 'fill' as const,
            selector: input.selector,
            value: this.getTestValueForInput(input),
            description: `Fill ${input.label || input.name || 'input'}`
          }))
        ],
        expectedResult: 'All text form fields should accept valid input',
        priority: 1
      });
    }

    // Test 2: Required field validation
    const requiredInputs = form.inputs.filter((i: any) => i.required);
    if (requiredInputs.length > 0) {
      tests.push({
        id: `test_${startId + 1}`,
        name: `Form: Required field validation works`,
        description: 'Verify that submitting with empty required fields shows errors',
        category: 'form-validation' as TestCategory,
        steps: [
          {
            action: 'navigate',
            value: pageUrl,
            description: `Navigate to ${pageUrl}`
          },
          {
            action: 'click',
            selector: `${form.selector} [type="submit"], ${form.selector} button:has-text("Submit")`,
            description: 'Attempt to submit empty form'
          },
          {
            action: 'assertVisible',
            selector: '.error, .invalid, [class*="error"], :invalid',
            description: 'Check for validation error indicators'
          }
        ],
        expectedResult: 'Validation errors should be displayed for required fields',
        priority: 1
      });
    }

    return tests;
  }

  private generateInputTest(input: DetectedElement, id: number): TestCase | null {
    if (!input.isVisible) return null;

    const inputName = input.text || input.attributes.name || 'Input field';
    const inputType = input.attributes.type || 'text';
    const tagName = input.tagName?.toLowerCase() || 'input';

    // Skip checkbox and radio - they need different handling
    if (inputType === 'checkbox' || inputType === 'radio') {
      return {
        id: `test_${id}`,
        name: `Input: "${inputName}" can be toggled`,
        description: `Verify that the ${inputType} can be checked/unchecked`,
        category: 'form-validation' as TestCategory,
        element: input,
        steps: [
          {
            action: 'navigate',
            value: input.pageUrl,
            description: `Navigate to ${input.pageUrl}`
          },
          {
            action: 'check',
            selector: input.selector,
            description: `Check the "${inputName}" ${inputType}`
          }
        ],
        expectedResult: `${inputType} should be checkable`,
        priority: 3
      };
    }

    // Handle select elements
    if (tagName === 'select') {
      return {
        id: `test_${id}`,
        name: `Select: "${inputName}" can select option`,
        description: `Verify that the select dropdown works`,
        category: 'form-validation' as TestCategory,
        element: input,
        steps: [
          {
            action: 'navigate',
            value: input.pageUrl,
            description: `Navigate to ${input.pageUrl}`
          },
          {
            action: 'click',
            selector: input.selector,
            description: `Click on "${inputName}" dropdown`
          }
        ],
        expectedResult: 'Select dropdown should be clickable',
        priority: 3
      };
    }

    return {
      id: `test_${id}`,
      name: `Input: "${inputName}" accepts valid input`,
      description: `Verify that the input field accepts and displays valid input`,
      category: 'form-validation' as TestCategory,
      element: input,
      steps: [
        {
          action: 'navigate',
          value: input.pageUrl,
          description: `Navigate to ${input.pageUrl}`
        },
        {
          action: 'fill',
          selector: input.selector,
          value: this.getTestValueForInputType(inputType),
          description: `Fill the "${inputName}" field`
        },
        {
          action: 'assertValue',
          selector: input.selector,
          value: this.getTestValueForInputType(inputType),
          description: 'Verify input value was set correctly'
        }
      ],
      expectedResult: 'Input should accept and display the entered value',
      priority: 2
    };
  }

  private generateLinkTest(link: DetectedElement, id: number): TestCase | null {
    if (!link.isVisible) return null;

    const href = link.attributes.href;
    const isExternal = link.attributes.isExternal === 'true';
    const linkText = link.text || href || 'Link';

    if (isExternal) {
      return {
        id: `test_${id}`,
        name: `Link: "${linkText}" has valid href`,
        description: 'Verify external link has valid URL format',
        category: 'navigation' as TestCategory,
        element: link,
        steps: [
          {
            action: 'navigate',
            value: link.pageUrl,
            description: `Navigate to ${link.pageUrl}`
          },
          {
            action: 'assertVisible',
            selector: link.selector,
            description: `Verify link "${linkText}" is visible`
          }
        ],
        expectedResult: 'External link should be visible with valid href',
        priority: 3
      };
    }

    return {
      id: `test_${id}`,
      name: `Navigation: "${linkText}" navigates correctly`,
      description: `Verify clicking "${linkText}" navigates to expected page`,
      category: 'navigation' as TestCategory,
      element: link,
      steps: [
        {
          action: 'navigate',
          value: link.pageUrl,
          description: `Navigate to ${link.pageUrl}`
        },
        {
          action: 'click',
          selector: link.selector,
          description: `Click "${linkText}"`
        },
        {
          action: 'assertUrl',
          value: href,
          description: 'Verify navigation to expected URL'
        }
      ],
      expectedResult: `Should navigate to ${href}`,
      priority: 2
    };
  }

  private generateModalTest(trigger: DetectedElement, id: number): TestCase | null {
    if (!trigger.isVisible || !trigger.isEnabled) return null;

    const triggerText = trigger.text || 'Modal trigger';

    return {
      id: `test_${id}`,
      name: `Modal: "${triggerText}" opens and closes modal`,
      description: 'Verify modal can be opened and closed',
      category: 'ui' as TestCategory,
      element: trigger,
      steps: [
        {
          action: 'navigate',
          value: trigger.pageUrl,
          description: `Navigate to ${trigger.pageUrl}`
        },
        {
          action: 'click',
          selector: trigger.selector,
          description: `Click "${triggerText}" to open modal`
        },
        {
          action: 'waitForSelector',
          selector: '[role="dialog"], .modal.show, .MuiDialog-root, [aria-modal="true"]',
          description: 'Wait for modal to appear'
        },
        {
          action: 'assertVisible',
          selector: '[role="dialog"], .modal.show, .MuiDialog-root, [aria-modal="true"]',
          description: 'Verify modal is visible'
        }
      ],
      expectedResult: 'Modal should open when trigger is clicked',
      priority: 2
    };
  }

  private getTestValueForInput(input: any): string {
    return this.getTestValueForInputType(input.type, input.name);
  }

  private getTestValueForInputType(type: string, name?: string): string {
    const nameLower = (name || '').toLowerCase();

    // Check name for hints
    if (nameLower.includes('email')) return 'test@example.com';
    if (nameLower.includes('phone') || nameLower.includes('tel')) return '555-123-4567';
    if (nameLower.includes('password')) return 'TestPassword123!';
    if (nameLower.includes('name')) return 'Test User';
    if (nameLower.includes('url') || nameLower.includes('website')) return 'https://example.com';
    if (nameLower.includes('date')) return '2024-01-15';
    if (nameLower.includes('age') || nameLower.includes('number')) return '25';

    // Check type
    switch (type) {
      case 'email': return 'test@example.com';
      case 'password': return 'TestPassword123!';
      case 'tel': return '555-123-4567';
      case 'number': return '42';
      case 'url': return 'https://example.com';
      case 'date': return '2024-01-15';
      case 'datetime-local': return '2024-01-15T10:30';
      case 'time': return '10:30';
      case 'search': return 'test search';
      default: return 'Test input value';
    }
  }

  /**
   * Merge AI suggestions with basic analysis
   */
  mergeWithAISuggestions(basicTests: TestCase[], aiSuggestions: AITestSuggestion): TestCase[] {
    // Start with basic tests
    const allTests = [...basicTests];

    // Add AI-suggested tests that don't duplicate existing ones
    for (const aiTest of aiSuggestions.testCases) {
      const isDuplicate = basicTests.some(
        t => t.element?.selector === aiTest.element?.selector && t.category === aiTest.category
      );
      if (!isDuplicate) {
        allTests.push(aiTest);
      }
    }

    // Sort by priority
    allTests.sort((a, b) => a.priority - b.priority);

    return allTests;
  }
}

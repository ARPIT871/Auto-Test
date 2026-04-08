export const TEST_GENERATION_PROMPT = `You are an expert QA engineer. Analyze the following web application structure and generate comprehensive test cases.

## Page Analysis:
{{PAGE_SUMMARY}}

## Instructions:
Generate test cases that cover:
1. **Functionality Tests**: Verify buttons work, forms submit correctly
2. **UI Tests**: Check elements are visible and properly positioned
3. **Form Validation Tests**: Test required fields, input validation, error messages
4. **Navigation Tests**: Verify links navigate to correct pages
5. **Toast/Notification Tests**: Verify feedback messages appear

For each test, provide:
- A clear name describing what's being tested
- Step-by-step actions to perform
- Expected results
- Priority (1=critical, 2=important, 3=nice-to-have)

Focus on:
- User-facing functionality
- Common error scenarios
- Edge cases for form inputs
- Accessibility considerations

Return your response in this JSON format:
\`\`\`json
{
  "testCases": [
    {
      "id": "ai_test_1",
      "name": "Test name",
      "description": "What this test verifies",
      "category": "functionality|form-validation|navigation|ui|toast",
      "steps": [
        {"action": "navigate|click|fill|select|assertVisible|assertText|waitForSelector|waitForToast", "selector": "CSS selector", "value": "optional value", "description": "Step description"}
      ],
      "expectedResult": "What should happen",
      "priority": 1
    }
  ],
  "insights": [
    "Observation about the application's testability",
    "Potential issues detected"
  ],
  "recommendations": [
    "Suggestion for improving test coverage",
    "Best practices to implement"
  ]
}
\`\`\`

Generate 5-15 high-quality test cases based on the page analysis.`;

export const FAILURE_ANALYSIS_PROMPT = `Analyze this test failure and explain the likely root cause:

## Test: {{TEST_NAME}}

## Test Steps:
{{TEST_STEPS}}

## Error:
{{ERROR}}

Provide a brief analysis of:
1. What likely caused this failure
2. Whether it's a test issue or application bug
3. Severity of the issue`;

export const FIX_SUGGESTION_PROMPT = `Based on this test failure, suggest how to fix it:

## Test: {{TEST_NAME}}

## Test Steps:
{{TEST_STEPS}}

## Error:
{{ERROR}}

Provide:
1. Suggested fix for the application (if it's a bug)
2. Suggested test modification (if the test needs updating)
3. Any workarounds if the issue is complex`;

export const PAGE_ANALYSIS_PROMPT = `Analyze this web page and identify all testable elements:

## Page URL: {{URL}}
## Page Title: {{TITLE}}
## HTML Structure (summarized):
{{HTML_SUMMARY}}

Identify:
1. Interactive elements (buttons, links, form inputs)
2. Dynamic content areas
3. Toast/notification containers
4. Modal dialogs
5. Navigation elements

Return a structured analysis of testable components.`;

export const CODE_TEST_GENERATION_PROMPT = `You are an expert software tester. Analyze the following codebase and generate comprehensive test cases.

## Code Analysis:
{{CODE_ANALYSIS}}

## Instructions:
Generate test cases that cover:
1. **Unit Tests**: Test individual functions and methods
2. **Integration Tests**: Test component interactions
3. **Edge Cases**: Handle boundary conditions, null values, empty inputs
4. **Error Handling**: Verify error scenarios are handled correctly
5. **API Tests**: If API endpoints are present, test request/response

For each file analyzed, generate appropriate tests using the detected framework (Jest, Vitest, Playwright, etc.).

Return your response in this format:
\`\`\`json
{
  "testFiles": [
    {
      "filePath": "path/to/test.spec.ts",
      "framework": "jest|vitest|playwright|mocha",
      "imports": ["import statements needed"],
      "tests": [
        {
          "name": "should do something",
          "type": "unit|integration|e2e",
          "code": "test('should do something', () => { ... })"
        }
      ]
    }
  ],
  "coverage": {
    "functions": ["list of functions covered"],
    "components": ["list of components covered"],
    "endpoints": ["list of API endpoints covered"]
  },
  "recommendations": [
    "Suggestions for improving test coverage"
  ]
}
\`\`\`

Generate comprehensive, runnable test code.`;

export const COMPONENT_ANALYSIS_PROMPT = `Analyze this React/Vue/Angular component and identify:

## Component Code:
{{COMPONENT_CODE}}

1. Props/inputs and their types
2. State management
3. Event handlers
4. Side effects (API calls, subscriptions)
5. Child components
6. Render conditions

Provide a structured analysis for test generation.`;

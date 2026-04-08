# AutoTest MCP Server

Use AutoTest directly from Claude Desktop, Claude Code, or any MCP-compatible client!

## What is MCP?

MCP (Model Context Protocol) is an open protocol that allows AI assistants like Claude to connect to external tools and data sources. With the AutoTest MCP server, Claude can:

- Run automated web tests on any URL
- Analyze your codebase and generate tests
- Crawl websites and discover elements
- Test API endpoints
- Use local LLMs via Ollama

## Quick Setup

### 1. Install Dependencies

```bash
cd autotest
npm install
```

### 2. Configure Claude Desktop

Add to your Claude Desktop config file:

**Windows:** `%APPDATA%\Claude\claude_desktop_config.json`
**macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
**Linux:** `~/.config/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "autotest": {
      "command": "npx",
      "args": ["tsx", "C:/path/to/autotest/src/mcp-server.ts"],
      "env": {
        "ANTHROPIC_API_KEY": "your-api-key"
      }
    }
  }
}
```

### 3. Restart Claude Desktop

Close and reopen Claude Desktop. You should see the AutoTest tools available.

## Available Tools

### 1. run_web_tests

Run automated UI tests on a web application.

**Example prompts:**
- "Run tests on https://example.com"
- "Test the login page at https://myapp.com/login"
- "Check all buttons and forms on https://mysite.com"

**Parameters:**
- `url` (required): The URL to test
- `depth`: Crawl depth (default: 2)
- `aiProvider`: claude, openai, gemini, or ollama (default: claude)
- `headless`: Run browser headless (default: true)
- `sections`: Test sections like buttons, forms, toasts, navigation

### 2. analyze_codebase

Analyze source code and generate tests.

**Example prompts:**
- "Analyze my React app in ./src and generate tests"
- "Generate Jest tests for my Node.js API"
- "What components are in my codebase?"

**Parameters:**
- `path` (required): Path to source code
- `aiProvider`: AI to use for test generation
- `framework`: jest, vitest, playwright, or mocha
- `dryRun`: Analyze only, don't generate files

### 3. crawl_website

Crawl a website and analyze its structure.

**Example prompts:**
- "Crawl https://example.com and show me all the forms"
- "What elements are on the homepage?"
- "Analyze the structure of this website"

**Parameters:**
- `url` (required): URL to crawl
- `depth`: How deep to crawl

### 4. test_api_endpoints

Capture and test API endpoints.

**Example prompts:**
- "Test the APIs used by https://myapp.com"
- "What API calls does this page make?"
- "Check if all API endpoints return valid responses"

**Parameters:**
- `url` (required): URL to capture APIs from
- `headless`: Run browser headless

### 5. check_ollama_status

Check if Ollama is available for local AI testing.

**Example prompts:**
- "Is Ollama running?"
- "Check my local LLM status"
- "Can I use local AI for tests?"

## Using with Ollama (Local LLM)

For privacy or offline use, you can use Ollama instead of cloud AI:

1. Install Ollama: https://ollama.ai
2. Pull a model: `ollama pull llama3.2`
3. Start Ollama: `ollama serve`
4. Ask Claude: "Run tests on https://example.com using ollama"

## Resources

The MCP server also exposes resources:

- **Test Reports**: Access previous test results
- **Recorded Flows**: Access saved test recordings

Ask Claude: "Show me the latest test report" or "List my recorded test flows"

## Environment Variables

| Variable | Description |
|----------|-------------|
| `ANTHROPIC_API_KEY` | Claude API key |
| `OPENAI_API_KEY` | OpenAI API key |
| `GOOGLE_API_KEY` | Gemini API key |
| `OLLAMA_HOST` | Ollama URL (default: http://localhost:11434) |
| `OLLAMA_MODEL` | Ollama model (default: llama3.2) |

## Troubleshooting

### Server not appearing in Claude Desktop

1. Check the config file path is correct
2. Ensure Node.js and npm are installed
3. Run `npm install` in the autotest directory
4. Check Claude Desktop logs for errors

### Tests failing

1. Ensure Playwright browsers are installed: `npx playwright install`
2. Check if the target URL is accessible
3. Try with `headless: false` to see what's happening

### Ollama not connecting

1. Ensure Ollama is running: `ollama serve`
2. Check the model is downloaded: `ollama list`
3. Verify the URL: `curl http://localhost:11434/api/tags`

## Example Conversation

**You:** "Test the website at https://example.com and tell me about any issues"

**Claude:** *Uses run_web_tests tool*

"I ran automated tests on https://example.com. Here are the results:

- Pages Analyzed: 3
- Elements Found: 45
- Tests Generated: 12
- Tests Passed: 10
- Tests Failed: 2
- Pass Rate: 83.3%

Failed Tests:
1. **Contact Form Submit**: Form submission returned 404 error
2. **Newsletter Signup**: Email validation not working for valid emails

Would you like me to investigate these issues further?"

---

Built with love for automated testing enthusiasts.

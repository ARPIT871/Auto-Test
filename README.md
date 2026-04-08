# AutoTest - AI-Powered Web Application Testing

AutoTest is an intelligent testing automation tool that uses AI to automatically discover, generate, and execute tests for web applications. It crawls your website, detects UI elements (buttons, forms, modals, toasts, navigation), generates smart test cases using AI, and executes them with Playwright — all with a single command.

## Features

- **Automated Web Crawling** — Recursively crawls your website to discover all pages and interactive elements
- **AI-Powered Test Generation** — Uses Claude, OpenAI, Gemini, or local Ollama models to generate intelligent test cases
- **UI Element Detection** — Automatically detects buttons, forms, inputs, modals, toasts, and navigation links
- **API Testing** — Intercepts network requests and generates API test cases
- **Codebase Analysis** — Scans React, Vue, Angular, and Svelte components to generate unit and integration tests
- **Action Recording & Replay** — Record user interactions and replay them as automated tests
- **MCP Server** — Integrates directly with Claude Desktop and Claude Code via Model Context Protocol
- **Multiple AI Providers** — Supports Claude, OpenAI, Gemini, and Ollama (free local AI)
- **HTML & JSON Reports** — Generates detailed test reports with screenshots

## Tech Stack

- **TypeScript** — Fully typed codebase
- **Playwright** — Browser automation and testing
- **MCP SDK** — Model Context Protocol integration for Claude Desktop/Code
- **Anthropic SDK / OpenAI SDK / Google Generative AI** — Multi-provider AI support
- **Commander** — CLI framework
- **Zod** — Runtime type validation
- **Handlebars** — Report templating

## Quick Start

### Installation

```bash
npm install
npx playwright install
```

### One-Command Setup

```bash
npx autotest-setup
```

The setup wizard will configure Claude Desktop or Claude Code automatically and optionally set up Ollama for free local AI.

### CLI Usage

```bash
# Run web UI tests on a website
npx autotest run https://example.com

# Analyze source code and generate tests
npx autotest analyze ./src --ai ollama

# Capture and test API endpoints
npx autotest api https://example.com

# Crawl and analyze website structure
npx autotest crawl https://example.com

# Record user actions for replay
npx autotest record https://example.com

# Replay recorded test flows
npx autotest replay <flow-file>

# Check local Ollama AI status
npx autotest ollama-status
```

## AI Providers

| Provider   | Cost      | Setup                                                                 |
| ---------- | --------- | --------------------------------------------------------------------- |
| **Ollama** | Free      | `ollama pull llama3.2`                                                |
| Gemini     | Free tier | Get key at [Google AI Studio](https://makersuite.google.com/app/apikey) |
| Claude     | Paid      | Get key at [Anthropic Console](https://console.anthropic.com)         |
| OpenAI     | Paid      | Get key at [OpenAI](https://platform.openai.com/api-keys)            |

## MCP Integration (Claude Desktop / Claude Code)

AutoTest works as an MCP server, allowing Claude to run tests directly through natural language:

### Claude Desktop

Add to your config (`%APPDATA%\Claude\claude_desktop_config.json` on Windows, `~/Library/Application Support/Claude/claude_desktop_config.json` on Mac):

```json
{
  "mcpServers": {
    "autotest": {
      "command": "npx",
      "args": ["-y", "@anthropic/autotest-mcp"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add autotest "npx -y @anthropic/autotest-mcp"
```

Then just ask Claude naturally: *"Test https://mywebsite.com"* or *"Analyze my React app and generate tests"*.

## Project Structure

```
src/
├── ai/              # AI provider clients (Claude, OpenAI, Gemini, Ollama)
├── api/             # API testing (network interception, test generation)
├── auth/            # Authentication management (cookies, sessions, login)
├── core/            # Core engine (crawler, analyzer, test generator, executor)
├── detectors/       # UI element detectors (buttons, forms, modals, toasts, links)
├── reporters/       # Test report generators (HTML, JSON, console)
├── types/           # TypeScript type definitions
├── utils/           # Utilities (screenshots, logging, wait helpers)
├── index.ts         # CLI entry point
├── mcp-server.ts    # MCP server for Claude integration
└── setup.ts         # Interactive setup wizard
```

## Environment Variables

| Variable           | Description                                    |
| ------------------ | ---------------------------------------------- |
| `ANTHROPIC_API_KEY` | Claude API key                                |
| `OPENAI_API_KEY`    | OpenAI API key                                |
| `GOOGLE_API_KEY`    | Gemini API key                                |
| `OLLAMA_HOST`       | Ollama URL (default: `http://localhost:11434`) |
| `OLLAMA_MODEL`      | Ollama model (default: `llama3.2`)            |

## Using Ollama (Free Local AI)

1. Install Ollama from [ollama.ai](https://ollama.ai)
2. Pull a model: `ollama pull llama3.2`
3. Start the server: `ollama serve`
4. Run tests: `npx autotest run https://example.com --ai ollama`

## License

MIT

#!/usr/bin/env node

/**
 * AutoTest Setup Wizard
 * One-command setup for Claude Desktop, Claude Code, or standalone use
 */

import { mkdir, readFile, writeFile, access } from 'fs/promises';
import { join, dirname } from 'path';
import { homedir, platform } from 'os';
import { createInterface } from 'readline';
import { execSync } from 'child_process';

const PACKAGE_PATH = dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));

interface SetupOptions {
  target: 'claude-desktop' | 'claude-code' | 'standalone';
  installOllama: boolean;
  ollamaModel: string;
}

async function prompt(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => {
    rl.question(question, answer => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function select(question: string, options: string[]): Promise<number> {
  console.log(`\n${question}`);
  options.forEach((opt, i) => console.log(`  ${i + 1}. ${opt}`));
  const answer = await prompt(`\nEnter choice (1-${options.length}): `);
  const choice = parseInt(answer) - 1;
  return choice >= 0 && choice < options.length ? choice : 0;
}

function getClaudeDesktopConfigPath(): string {
  const home = homedir();
  switch (platform()) {
    case 'win32':
      return join(process.env.APPDATA || join(home, 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json');
    case 'darwin':
      return join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
    default:
      return join(home, '.config', 'Claude', 'claude_desktop_config.json');
  }
}

function getClaudeCodeConfigPath(): string {
  const home = homedir();
  return join(home, '.claude', 'settings.json');
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function readJsonFile(path: string): Promise<any> {
  try {
    const content = await readFile(path, 'utf-8');
    return JSON.parse(content);
  } catch {
    return {};
  }
}

async function writeJsonFile(path: string, data: any): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(data, null, 2));
}

function getMcpServerConfig(): any {
  // Get the path to mcp-server.ts relative to this package
  const serverPath = join(PACKAGE_PATH, 'mcp-server.ts');

  return {
    command: 'npx',
    args: ['tsx', serverPath]
  };
}

async function setupClaudeDesktop(): Promise<void> {
  const configPath = getClaudeDesktopConfigPath();
  console.log(`\n📁 Config location: ${configPath}`);

  const config = await readJsonFile(configPath);

  if (!config.mcpServers) {
    config.mcpServers = {};
  }

  config.mcpServers.autotest = getMcpServerConfig();

  await writeJsonFile(configPath, config);
  console.log('✅ Claude Desktop configured!');
  console.log('\n⚠️  Please restart Claude Desktop to apply changes.');
}

async function setupClaudeCode(): Promise<void> {
  const configPath = getClaudeCodeConfigPath();
  console.log(`\n📁 Config location: ${configPath}`);

  const config = await readJsonFile(configPath);

  if (!config.mcpServers) {
    config.mcpServers = {};
  }

  config.mcpServers.autotest = getMcpServerConfig();

  await writeJsonFile(configPath, config);
  console.log('✅ Claude Code configured!');
  console.log('\n⚠️  Please restart Claude Code to apply changes.');
}

async function checkOllama(): Promise<boolean> {
  try {
    execSync('ollama --version', { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function setupOllama(model: string): Promise<void> {
  const hasOllama = await checkOllama();

  if (!hasOllama) {
    console.log('\n📥 Ollama not found.');
    console.log('   Install from: https://ollama.ai');

    if (platform() === 'win32') {
      console.log('   Or run: winget install Ollama.Ollama');
    } else if (platform() === 'darwin') {
      console.log('   Or run: brew install ollama');
    } else {
      console.log('   Or run: curl -fsSL https://ollama.ai/install.sh | sh');
    }
    return;
  }

  console.log('\n📥 Pulling Ollama model...');
  try {
    execSync(`ollama pull ${model}`, { stdio: 'inherit' });
    console.log(`✅ Model "${model}" ready!`);
  } catch (error) {
    console.log(`⚠️  Could not pull model. Run manually: ollama pull ${model}`);
  }
}

async function installPlaywright(): Promise<void> {
  console.log('\n📥 Installing Playwright browsers...');
  try {
    execSync('npx playwright install chromium', { stdio: 'inherit' });
    console.log('✅ Playwright ready!');
  } catch {
    console.log('⚠️  Could not install Playwright. Run manually: npx playwright install');
  }
}

async function main(): Promise<void> {
  console.log(`
╔═══════════════════════════════════════════════════════════╗
║                                                           ║
║     🧪 AutoTest Setup Wizard                              ║
║     AI-Powered Automated Testing                          ║
║                                                           ║
╚═══════════════════════════════════════════════════════════╝
`);

  // Step 1: Choose target
  const targetChoice = await select('Where do you want to use AutoTest?', [
    'Claude Desktop (recommended)',
    'Claude Code (CLI)',
    'Standalone (CLI only)',
  ]);

  const targets = ['claude-desktop', 'claude-code', 'standalone'] as const;
  const target = targets[targetChoice];

  // Step 2: AI Provider
  const aiChoice = await select('Which AI do you want to use for test generation?', [
    'Ollama (free, runs locally - recommended)',
    'I have my own API keys (Claude/OpenAI/Gemini)',
    'Skip AI setup for now',
  ]);

  // Step 3: Setup based on choices
  console.log('\n🚀 Setting up AutoTest...\n');

  // Install Playwright
  await installPlaywright();

  // Setup Ollama if chosen
  if (aiChoice === 0) {
    const modelChoice = await select('Which Ollama model?', [
      'llama3.2 (recommended, 3GB)',
      'mistral (good quality, 4GB)',
      'codellama (code-focused, 4GB)',
      'phi3 (small & fast, 2GB)',
    ]);
    const models = ['llama3.2', 'mistral', 'codellama', 'phi3'];
    await setupOllama(models[modelChoice]);
  }

  // Setup for chosen platform
  if (target === 'claude-desktop') {
    await setupClaudeDesktop();
  } else if (target === 'claude-code') {
    await setupClaudeCode();
  }

  // Done!
  console.log(`
╔═══════════════════════════════════════════════════════════╗
║  ✅ Setup Complete!                                       ║
╚═══════════════════════════════════════════════════════════╝

`);

  if (target === 'claude-desktop') {
    console.log(`📱 Using with Claude Desktop:
   1. Restart Claude Desktop
   2. Ask Claude: "Test https://example.com"
   3. Or: "Analyze my code in ./src and generate tests"
`);
  } else if (target === 'claude-code') {
    console.log(`💻 Using with Claude Code:
   1. Restart Claude Code
   2. Ask: "Test https://example.com"
   3. Or: "Analyze my code in ./src"
`);
  }

  console.log(`🖥️  Using CLI directly:
   npx autotest run https://example.com
   npx autotest analyze ./src --ai ollama
   npx autotest --help
`);

  if (aiChoice === 0) {
    console.log(`🤖 Using Ollama (free, local AI):
   Make sure Ollama is running: ollama serve
   Then add "--ai ollama" or tell Claude "using ollama"
`);
  }
}

main().catch(console.error);

import Conf from 'conf';
import { Config, AIProvider, AuthConfig } from '../types/index.js';
import { join } from 'path';
import { homedir } from 'os';

const store = new Conf({
  projectName: 'autotest',
  schema: {
    apiKeys: {
      type: 'object',
      properties: {
        claude: { type: 'string' },
        openai: { type: 'string' },
        gemini: { type: 'string' }
      }
    },
    ollama: {
      type: 'object',
      properties: {
        baseUrl: { type: 'string', default: 'http://localhost:11434' },
        model: { type: 'string', default: 'llama3.2' }
      }
    },
    sessions: {
      type: 'object',
      additionalProperties: {
        type: 'object',
        properties: {
          cookies: { type: 'string' },
          localStorage: { type: 'string' }
        }
      }
    },
    defaultProvider: {
      type: 'string',
      enum: ['claude', 'openai', 'gemini', 'ollama'],
      default: 'claude'
    }
  }
});

export const DEFAULT_CONFIG: Omit<Config, 'url'> = {
  depth: 3,
  aiProvider: 'claude',
  sections: ['buttons', 'forms', 'toasts', 'navigation'],
  timeout: 30000,
  headless: true,
  screenshotOnFailure: true,
  outputDir: './autotest-results'
};

export function getConfig(overrides: Partial<Config> & { url: string }): Config {
  return {
    ...DEFAULT_CONFIG,
    ...overrides
  };
}

export function setApiKey(provider: AIProvider, key: string): void {
  const apiKeys = store.get('apiKeys', {}) as Record<string, string>;
  apiKeys[provider] = key;
  store.set('apiKeys', apiKeys);
}

export function getApiKey(provider: AIProvider): string | undefined {
  const apiKeys = store.get('apiKeys', {}) as Record<string, string>;

  // First check stored keys
  if (apiKeys[provider]) {
    return apiKeys[provider];
  }

  // Fall back to environment variables
  if (provider === 'claude') {
    return process.env.ANTHROPIC_API_KEY;
  } else if (provider === 'openai') {
    return process.env.OPENAI_API_KEY;
  } else if (provider === 'gemini') {
    return process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY;
  }

  return undefined;
}

export function saveSession(name: string, cookies: string, localStorage?: string): void {
  const sessions = store.get('sessions', {}) as Record<string, { cookies: string; localStorage?: string }>;
  sessions[name] = { cookies, localStorage };
  store.set('sessions', sessions);
}

export function getSession(name: string): { cookies: string; localStorage?: string } | undefined {
  const sessions = store.get('sessions', {}) as Record<string, { cookies: string; localStorage?: string }>;
  return sessions[name];
}

export function listSessions(): string[] {
  const sessions = store.get('sessions', {}) as Record<string, unknown>;
  return Object.keys(sessions);
}

export function deleteSession(name: string): boolean {
  const sessions = store.get('sessions', {}) as Record<string, unknown>;
  if (sessions[name]) {
    delete sessions[name];
    store.set('sessions', sessions);
    return true;
  }
  return false;
}

export function getOutputDir(): string {
  return join(process.cwd(), 'autotest-results');
}

export function getConfigPath(): string {
  return store.path;
}

// Ollama configuration
export interface OllamaConfig {
  baseUrl: string;
  model: string;
}

export function getOllamaConfig(): OllamaConfig {
  const ollama = store.get('ollama', {}) as Partial<OllamaConfig>;
  return {
    baseUrl: ollama.baseUrl || process.env.OLLAMA_HOST || 'http://localhost:11434',
    model: ollama.model || process.env.OLLAMA_MODEL || 'llama3.2'
  };
}

export function setOllamaConfig(config: Partial<OllamaConfig>): void {
  const current = getOllamaConfig();
  store.set('ollama', { ...current, ...config });
}

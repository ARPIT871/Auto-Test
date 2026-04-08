import { readdir, readFile, stat } from 'fs/promises';
import { join, extname, relative } from 'path';
import { logger } from '../utils/logger.js';

export interface FileAnalysis {
  path: string;
  relativePath: string;
  type: FileType;
  language: string;
  content: string;
  analysis: CodeAnalysis;
}

export interface CodeAnalysis {
  functions: FunctionInfo[];
  classes: ClassInfo[];
  components: ComponentInfo[];
  exports: string[];
  imports: ImportInfo[];
  apiEndpoints: ApiEndpointInfo[];
}

export interface FunctionInfo {
  name: string;
  params: string[];
  returnType?: string;
  isAsync: boolean;
  isExported: boolean;
  lineNumber: number;
}

export interface ClassInfo {
  name: string;
  methods: FunctionInfo[];
  properties: string[];
  isExported: boolean;
  lineNumber: number;
}

export interface ComponentInfo {
  name: string;
  type: 'react' | 'vue' | 'angular' | 'svelte';
  props: string[];
  state: string[];
  hooks: string[];
  isExported: boolean;
  lineNumber: number;
}

export interface ImportInfo {
  module: string;
  imports: string[];
  isDefault: boolean;
}

export interface ApiEndpointInfo {
  method: string;
  path: string;
  handler: string;
  lineNumber: number;
}

export type FileType = 'component' | 'utility' | 'api' | 'config' | 'test' | 'style' | 'other';

const SUPPORTED_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.vue', '.svelte'];
const IGNORE_DIRS = ['node_modules', '.git', 'dist', 'build', 'coverage', '.next', '.nuxt'];
const IGNORE_FILES = ['.d.ts', '.min.js', '.bundle.js'];

export class CodebaseAnalyzer {
  private rootPath: string;
  private maxFileSize: number;

  constructor(rootPath: string, maxFileSize = 100000) {
    this.rootPath = rootPath;
    this.maxFileSize = maxFileSize;
  }

  async analyze(): Promise<FileAnalysis[]> {
    logger.info(`Analyzing codebase at: ${this.rootPath}`);
    const files = await this.scanDirectory(this.rootPath);
    const analyses: FileAnalysis[] = [];

    for (const file of files) {
      try {
        const analysis = await this.analyzeFile(file);
        if (analysis) {
          analyses.push(analysis);
        }
      } catch (error) {
        logger.debug(`Failed to analyze ${file}: ${error}`);
      }
    }

    logger.info(`Analyzed ${analyses.length} files`);
    return analyses;
  }

  private async scanDirectory(dir: string): Promise<string[]> {
    const files: string[] = [];

    try {
      const entries = await readdir(dir, { withFileTypes: true });

      for (const entry of entries) {
        const fullPath = join(dir, entry.name);

        if (entry.isDirectory()) {
          if (!IGNORE_DIRS.includes(entry.name) && !entry.name.startsWith('.')) {
            const subFiles = await this.scanDirectory(fullPath);
            files.push(...subFiles);
          }
        } else if (entry.isFile()) {
          const ext = extname(entry.name);
          const isIgnored = IGNORE_FILES.some(pattern => entry.name.endsWith(pattern));

          if (SUPPORTED_EXTENSIONS.includes(ext) && !isIgnored) {
            files.push(fullPath);
          }
        }
      }
    } catch (error) {
      logger.debug(`Failed to scan directory ${dir}: ${error}`);
    }

    return files;
  }

  private async analyzeFile(filePath: string): Promise<FileAnalysis | null> {
    const stats = await stat(filePath);
    if (stats.size > this.maxFileSize) {
      logger.debug(`Skipping large file: ${filePath}`);
      return null;
    }

    const content = await readFile(filePath, 'utf-8');
    const ext = extname(filePath);
    const relativePath = relative(this.rootPath, filePath);

    const analysis: CodeAnalysis = {
      functions: this.extractFunctions(content),
      classes: this.extractClasses(content),
      components: this.extractComponents(content, ext),
      exports: this.extractExports(content),
      imports: this.extractImports(content),
      apiEndpoints: this.extractApiEndpoints(content)
    };

    return {
      path: filePath,
      relativePath,
      type: this.determineFileType(relativePath, content, analysis),
      language: this.getLanguage(ext),
      content,
      analysis
    };
  }

  private extractFunctions(content: string): FunctionInfo[] {
    const functions: FunctionInfo[] = [];
    const lines = content.split('\n');

    // Match function declarations, arrow functions, and methods
    const patterns = [
      /^(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(([^)]*)\)/,
      /^(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?\([^)]*\)\s*(?::\s*\w+)?\s*=>/,
      /^(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?function/,
    ];

    lines.forEach((line, index) => {
      const trimmed = line.trim();
      for (const pattern of patterns) {
        const match = trimmed.match(pattern);
        if (match) {
          functions.push({
            name: match[1],
            params: match[2] ? match[2].split(',').map(p => p.trim()).filter(Boolean) : [],
            isAsync: trimmed.includes('async'),
            isExported: trimmed.startsWith('export'),
            lineNumber: index + 1
          });
          break;
        }
      }
    });

    return functions;
  }

  private extractClasses(content: string): ClassInfo[] {
    const classes: ClassInfo[] = [];
    const classRegex = /^(?:export\s+)?class\s+(\w+)/gm;
    const lines = content.split('\n');

    let match;
    while ((match = classRegex.exec(content)) !== null) {
      const lineNumber = content.substring(0, match.index).split('\n').length;
      classes.push({
        name: match[1],
        methods: [],
        properties: [],
        isExported: match[0].includes('export'),
        lineNumber
      });
    }

    return classes;
  }

  private extractComponents(content: string, ext: string): ComponentInfo[] {
    const components: ComponentInfo[] = [];

    if (ext === '.vue') {
      // Vue component
      const nameMatch = content.match(/name:\s*['"](\w+)['"]/);
      if (nameMatch) {
        components.push({
          name: nameMatch[1],
          type: 'vue',
          props: this.extractVueProps(content),
          state: this.extractVueState(content),
          hooks: [],
          isExported: true,
          lineNumber: 1
        });
      }
    } else if (ext === '.svelte') {
      // Svelte component
      components.push({
        name: 'SvelteComponent',
        type: 'svelte',
        props: this.extractSvelteProps(content),
        state: [],
        hooks: [],
        isExported: true,
        lineNumber: 1
      });
    } else if (ext === '.tsx' || ext === '.jsx') {
      // React component
      const reactComponents = this.extractReactComponents(content);
      components.push(...reactComponents);
    }

    return components;
  }

  private extractReactComponents(content: string): ComponentInfo[] {
    const components: ComponentInfo[] = [];

    // Function components
    const funcCompRegex = /(?:export\s+)?(?:const|function)\s+(\w+)\s*[=:]\s*(?:\([^)]*\)|[\w]+)\s*(?::\s*[\w<>]+)?\s*(?:=>|{)/g;
    const lines = content.split('\n');

    let match;
    while ((match = funcCompRegex.exec(content)) !== null) {
      const name = match[1];
      // Check if it's likely a React component (PascalCase and uses JSX)
      if (/^[A-Z]/.test(name)) {
        const lineNumber = content.substring(0, match.index).split('\n').length;
        components.push({
          name,
          type: 'react',
          props: this.extractReactProps(content, name),
          state: this.extractReactState(content),
          hooks: this.extractReactHooks(content),
          isExported: match[0].includes('export'),
          lineNumber
        });
      }
    }

    return components;
  }

  private extractReactProps(content: string, componentName: string): string[] {
    const props: string[] = [];

    // Look for interface or type for props
    const propsTypeRegex = new RegExp(`interface\\s+${componentName}Props\\s*{([^}]+)}`, 's');
    const match = content.match(propsTypeRegex);
    if (match) {
      const propsContent = match[1];
      const propMatches = propsContent.match(/(\w+)\s*[?]?:/g);
      if (propMatches) {
        props.push(...propMatches.map(p => p.replace(/[?:]/g, '').trim()));
      }
    }

    return props;
  }

  private extractReactState(content: string): string[] {
    const state: string[] = [];
    const stateRegex = /useState[<\s]*[\w\[\]|]+[>\s]*\(\s*[^)]*\)/g;

    let match;
    while ((match = stateRegex.exec(content)) !== null) {
      state.push(match[0]);
    }

    return state;
  }

  private extractReactHooks(content: string): string[] {
    const hooks: string[] = [];
    const hookRegex = /use\w+\s*\(/g;

    let match;
    while ((match = hookRegex.exec(content)) !== null) {
      const hookName = match[0].replace('(', '').trim();
      if (!hooks.includes(hookName)) {
        hooks.push(hookName);
      }
    }

    return hooks;
  }

  private extractVueProps(content: string): string[] {
    const props: string[] = [];
    const propsMatch = content.match(/props:\s*{([^}]+)}/s);
    if (propsMatch) {
      const propMatches = propsMatch[1].match(/(\w+):/g);
      if (propMatches) {
        props.push(...propMatches.map(p => p.replace(':', '').trim()));
      }
    }
    return props;
  }

  private extractVueState(content: string): string[] {
    const state: string[] = [];
    const dataMatch = content.match(/data\s*\(\)\s*{([^}]+return\s*{[^}]+})/s);
    if (dataMatch) {
      const stateMatches = dataMatch[1].match(/(\w+):/g);
      if (stateMatches) {
        state.push(...stateMatches.map(s => s.replace(':', '').trim()));
      }
    }
    return state;
  }

  private extractSvelteProps(content: string): string[] {
    const props: string[] = [];
    const exportRegex = /export\s+let\s+(\w+)/g;

    let match;
    while ((match = exportRegex.exec(content)) !== null) {
      props.push(match[1]);
    }

    return props;
  }

  private extractExports(content: string): string[] {
    const exports: string[] = [];
    const exportRegex = /export\s+(?:default\s+)?(?:const|let|var|function|class|interface|type)\s+(\w+)/g;

    let match;
    while ((match = exportRegex.exec(content)) !== null) {
      exports.push(match[1]);
    }

    return exports;
  }

  private extractImports(content: string): ImportInfo[] {
    const imports: ImportInfo[] = [];
    const importRegex = /import\s+(?:{([^}]+)}|(\w+))\s+from\s+['"]([^'"]+)['"]/g;

    let match;
    while ((match = importRegex.exec(content)) !== null) {
      imports.push({
        module: match[3],
        imports: match[1] ? match[1].split(',').map(i => i.trim()) : [match[2]],
        isDefault: !match[1]
      });
    }

    return imports;
  }

  private extractApiEndpoints(content: string): ApiEndpointInfo[] {
    const endpoints: ApiEndpointInfo[] = [];

    // Express-style routes
    const expressRegex = /(?:router|app)\.(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]/gi;

    // Next.js API routes
    const nextApiRegex = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)/gi;

    let match;
    while ((match = expressRegex.exec(content)) !== null) {
      const lineNumber = content.substring(0, match.index).split('\n').length;
      endpoints.push({
        method: match[1].toUpperCase(),
        path: match[2],
        handler: 'anonymous',
        lineNumber
      });
    }

    while ((match = nextApiRegex.exec(content)) !== null) {
      const lineNumber = content.substring(0, match.index).split('\n').length;
      endpoints.push({
        method: match[1].toUpperCase(),
        path: 'from filename',
        handler: match[1],
        lineNumber
      });
    }

    return endpoints;
  }

  private determineFileType(relativePath: string, content: string, analysis: CodeAnalysis): FileType {
    const lowerPath = relativePath.toLowerCase();

    if (lowerPath.includes('.test.') || lowerPath.includes('.spec.') || lowerPath.includes('__tests__')) {
      return 'test';
    }

    if (lowerPath.includes('/api/') || lowerPath.includes('/routes/') || analysis.apiEndpoints.length > 0) {
      return 'api';
    }

    if (analysis.components.length > 0) {
      return 'component';
    }

    if (lowerPath.includes('config') || lowerPath.includes('.config.')) {
      return 'config';
    }

    if (lowerPath.endsWith('.css') || lowerPath.endsWith('.scss') || lowerPath.endsWith('.less')) {
      return 'style';
    }

    if (analysis.functions.length > 0 || analysis.classes.length > 0) {
      return 'utility';
    }

    return 'other';
  }

  private getLanguage(ext: string): string {
    const langMap: Record<string, string> = {
      '.ts': 'typescript',
      '.tsx': 'typescript',
      '.js': 'javascript',
      '.jsx': 'javascript',
      '.vue': 'vue',
      '.svelte': 'svelte'
    };
    return langMap[ext] || 'unknown';
  }

  // Generate a summary for AI consumption
  buildSummary(analyses: FileAnalysis[]): string {
    let summary = '# Codebase Analysis\n\n';

    // Group by type
    const byType = new Map<FileType, FileAnalysis[]>();
    for (const analysis of analyses) {
      if (!byType.has(analysis.type)) {
        byType.set(analysis.type, []);
      }
      byType.get(analysis.type)!.push(analysis);
    }

    // Components
    const components = byType.get('component') || [];
    if (components.length > 0) {
      summary += '## Components\n\n';
      for (const file of components) {
        summary += `### ${file.relativePath}\n`;
        for (const comp of file.analysis.components) {
          summary += `- **${comp.name}** (${comp.type})\n`;
          if (comp.props.length > 0) {
            summary += `  - Props: ${comp.props.join(', ')}\n`;
          }
          if (comp.hooks.length > 0) {
            summary += `  - Hooks: ${comp.hooks.join(', ')}\n`;
          }
        }
        summary += '\n';
      }
    }

    // API endpoints
    const apis = byType.get('api') || [];
    if (apis.length > 0) {
      summary += '## API Endpoints\n\n';
      for (const file of apis) {
        summary += `### ${file.relativePath}\n`;
        for (const endpoint of file.analysis.apiEndpoints) {
          summary += `- \`${endpoint.method} ${endpoint.path}\`\n`;
        }
        summary += '\n';
      }
    }

    // Utilities
    const utilities = byType.get('utility') || [];
    if (utilities.length > 0) {
      summary += '## Utility Functions\n\n';
      for (const file of utilities) {
        summary += `### ${file.relativePath}\n`;
        for (const func of file.analysis.functions.filter(f => f.isExported)) {
          summary += `- \`${func.name}(${func.params.join(', ')})\`${func.isAsync ? ' async' : ''}\n`;
        }
        for (const cls of file.analysis.classes.filter(c => c.isExported)) {
          summary += `- class \`${cls.name}\`\n`;
        }
        summary += '\n';
      }
    }

    return summary;
  }
}

import chalk from 'chalk';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'success';

class Logger {
  private verbose = false;

  setVerbose(verbose: boolean) {
    this.verbose = verbose;
  }

  debug(message: string, ...args: unknown[]) {
    if (this.verbose) {
      console.error(chalk.gray(`[DEBUG] ${message}`), ...args);
    }
  }

  info(message: string, ...args: unknown[]) {
    console.error(chalk.blue(`[INFO] ${message}`), ...args);
  }

  warn(message: string, ...args: unknown[]) {
    console.error(chalk.yellow(`[WARN] ${message}`), ...args);
  }

  error(message: string, ...args: unknown[]) {
    console.error(chalk.red(`[ERROR] ${message}`), ...args);
  }

  success(message: string, ...args: unknown[]) {
    console.error(chalk.green(`[SUCCESS] ${message}`), ...args);
  }

  test(status: 'pass' | 'fail' | 'skip', name: string) {
    const icon = status === 'pass' ? chalk.green('✓') : status === 'fail' ? chalk.red('✗') : chalk.yellow('○');
    console.error(`  ${icon} ${name}`);
  }

  section(name: string) {
    console.error(chalk.cyan(`\n▸ ${name}`));
  }

  divider() {
    console.error(chalk.gray('─'.repeat(60)));
  }

  banner(title: string, subtitle?: string) {
    console.error('\n' + chalk.cyan('╔' + '═'.repeat(58) + '╗'));
    console.error(chalk.cyan('║') + chalk.bold.white(title.padStart(30 + title.length / 2).padEnd(58)) + chalk.cyan('║'));
    if (subtitle) {
      console.error(chalk.cyan('║') + chalk.gray(subtitle.padStart(30 + subtitle.length / 2).padEnd(58)) + chalk.cyan('║'));
    }
    console.error(chalk.cyan('╚' + '═'.repeat(58) + '╝\n'));
  }

  stats(label: string, value: string | number, color: 'green' | 'red' | 'yellow' | 'blue' = 'blue') {
    const colorFn = chalk[color];
    console.error(`  ${chalk.gray(label + ':')} ${colorFn(value)}`);
  }
}

export const logger = new Logger();

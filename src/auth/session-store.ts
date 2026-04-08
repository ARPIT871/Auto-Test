import { saveSession, getSession, listSessions, deleteSession } from '../core/config.js';
import { logger } from '../utils/logger.js';

export interface StoredSession {
  name: string;
  cookies: string;
  localStorage?: string;
  createdAt?: Date;
}

export function storeSession(name: string, cookies: string, localStorage?: string): void {
  saveSession(name, cookies, localStorage);
  logger.success(`Session "${name}" saved successfully`);
}

export function loadSession(name: string): StoredSession | null {
  const session = getSession(name);
  if (!session) {
    logger.warn(`Session "${name}" not found`);
    return null;
  }

  return {
    name,
    cookies: session.cookies,
    localStorage: session.localStorage
  };
}

export function getSavedSessions(): string[] {
  return listSessions();
}

export function removeSession(name: string): boolean {
  const deleted = deleteSession(name);
  if (deleted) {
    logger.success(`Session "${name}" deleted`);
  } else {
    logger.warn(`Session "${name}" not found`);
  }
  return deleted;
}

export function parseCookiesForContext(cookiesJson: string): any[] {
  try {
    return JSON.parse(cookiesJson);
  } catch {
    logger.error('Failed to parse session cookies');
    return [];
  }
}

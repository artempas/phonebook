import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import type { Contact } from '../shared/contact';

export const CURRENT_SCHEMA_VERSION = 1;

interface ContactCache {
  schemaVersion: number;
  importedAt: string;
  sourcePath: string;
  contacts: Contact[];
}

export type LoadCacheResult =
  | { status: 'empty' }
  | { status: 'ok'; contacts: Contact[] }
  | { status: 'corrupt' };

export class ContactRepository {
  constructor(private readonly cacheFilePath: string) {}

  load(): LoadCacheResult {
    if (!existsSync(this.cacheFilePath)) {
      return { status: 'empty' };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(this.cacheFilePath, 'utf-8'));
    } catch {
      this.quarantine();
      return { status: 'corrupt' };
    }

    if (!this.isValidCache(parsed)) {
      this.quarantine();
      return { status: 'corrupt' };
    }

    return { status: 'ok', contacts: parsed.contacts };
  }

  save(contacts: Contact[], sourcePath: string): void {
    const cache: ContactCache = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      importedAt: new Date().toISOString(),
      sourcePath,
      contacts,
    };
    mkdirSync(dirname(this.cacheFilePath), { recursive: true });
    writeFileSync(this.cacheFilePath, JSON.stringify(cache, null, 2), 'utf-8');
  }

  private isValidCache(value: unknown): value is ContactCache {
    return (
      typeof value === 'object' &&
      value !== null &&
      (value as ContactCache).schemaVersion === CURRENT_SCHEMA_VERSION &&
      Array.isArray((value as ContactCache).contacts)
    );
  }

  private quarantine(): void {
    const bakPath = `${this.cacheFilePath}.bak`;
    if (existsSync(bakPath)) {
      rmSync(bakPath);
    }
    renameSync(this.cacheFilePath, bakPath);
  }
}

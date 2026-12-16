import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import { isContact, type Contact } from '../shared/contact';

/**
 * Вторая версия добавила ручные правки: `overrides` хранит изменённые контакты
 * целиком, `deletedIds` — удалённые. В кэше остаётся неприкосновенный снимок
 * импорта, поэтому при реимпорте можно спросить пользователя, сохранять ли его
 * правки, и при ответе «сбросить» просто выбросить наложенный слой.
 *
 * Кэш первой версии читается и трактуется как снимок без правок: иначе первое
 * же обновление приложения выбросило бы книгу в карантин и потребовало
 * переимпорта.
 */
export const CURRENT_SCHEMA_VERSION = 2;
const LEGACY_SCHEMA_VERSION = 1;

export interface ContactChanges {
  overrides: Contact[];
  deletedIds: string[];
}

/**
 * Пустой набор правок. Функция, а не общая константа: вызывающая сторона
 * получает собственные массивы и не может случайно дописать в них чужое
 * состояние.
 */
export function noContactChanges(): ContactChanges {
  return { overrides: [], deletedIds: [] };
}

interface ContactCache {
  schemaVersion: number;
  importedAt: string;
  sourcePath: string;
  contacts: Contact[];
  overrides?: Contact[];
  deletedIds?: string[];
}

export type LoadCacheResult =
  | { status: 'empty' }
  | { status: 'ok'; contacts: Contact[]; changes: ContactChanges }
  | { status: 'corrupt' };

export class ContactRepository {
  constructor(private readonly cacheFilePath: string) {}

  load(): LoadCacheResult {
    if (!existsSync(this.cacheFilePath)) {
      return { status: 'empty' };
    }

    let raw: string;
    try {
      raw = readFileSync(this.cacheFilePath, 'utf-8');
    } catch {
      // Файл не удалось прочитать (занят антивирусом, вторым процессом и т.п.) —
      // это не значит, что кэш повреждён, поэтому в карантин его не отправляем:
      // при следующем запуске содержимое может как ни в чём не бывало прочитаться.
      return { status: 'corrupt' };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      this.quarantine();
      return { status: 'corrupt' };
    }

    if (!this.isValidCache(parsed)) {
      this.quarantine();
      return { status: 'corrupt' };
    }

    return {
      status: 'ok',
      contacts: parsed.contacts,
      changes: {
        overrides: parsed.overrides ?? [],
        deletedIds: parsed.deletedIds ?? [],
      },
    };
  }

  save(contacts: Contact[], sourcePath: string, changes: ContactChanges = noContactChanges()): void {
    const cache: ContactCache = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      importedAt: new Date().toISOString(),
      sourcePath,
      contacts,
      overrides: changes.overrides,
      deletedIds: changes.deletedIds,
    };
    mkdirSync(dirname(this.cacheFilePath), { recursive: true });
    // Пишем через временный файл в той же директории: обрыв записи не должен
    // оставить на месте кэша обрезанный JSON.
    const tempPath = `${this.cacheFilePath}.tmp`;
    writeFileSync(tempPath, JSON.stringify(cache, null, 2), 'utf-8');
    renameSync(tempPath, this.cacheFilePath);
  }

  private isValidCache(value: unknown): value is ContactCache {
    if (typeof value !== 'object' || value === null) {
      return false;
    }
    const cache = value as ContactCache;
    if (
      cache.schemaVersion !== CURRENT_SCHEMA_VERSION &&
      cache.schemaVersion !== LEGACY_SCHEMA_VERSION
    ) {
      return false;
    }
    if (!Array.isArray(cache.contacts) || !cache.contacts.every((entry) => isContact(entry))) {
      return false;
    }
    // Поля правок появились только во второй версии, поэтому отсутствие любого
    // из них — нормальное состояние старого кэша, а не повреждение.
    if (
      cache.overrides !== undefined &&
      (!Array.isArray(cache.overrides) || !cache.overrides.every((entry) => isContact(entry)))
    ) {
      return false;
    }
    if (
      cache.deletedIds !== undefined &&
      (!Array.isArray(cache.deletedIds) ||
        !cache.deletedIds.every((entry) => typeof entry === 'string'))
    ) {
      return false;
    }
    return true;
  }

  private quarantine(): void {
    const bakPath = `${this.cacheFilePath}.bak`;
    try {
      if (existsSync(bakPath)) {
        rmSync(bakPath);
      }
      renameSync(this.cacheFilePath, bakPath);
    } catch {
      // Не удалось отложить битый файл — не повод падать на старте.
      // Кэш всё равно считается непригодным, приложение предложит переимпорт.
    }
  }
}

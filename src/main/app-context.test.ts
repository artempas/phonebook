import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { AppContext } from './app-context';
import type { Contact } from '../shared/contact';
import type { ShortcutApi } from './hotkey-service';

const DEMO: Contact[] = [
  { id: 'a', fullName: 'Иванов Иван', position: '', division: '', department: '', phones: [] },
];

function shortcuts(): ShortcutApi {
  const registered = new Set<string>();
  return {
    register: (a) => {
      registered.add(a);
      return true;
    },
    unregister: (a) => {
      registered.delete(a);
    },
    isRegistered: (a) => registered.has(a),
  };
}

describe('AppContext', () => {
  let dir: string;

  const makeContext = (importer = async () => DEMO) =>
    new AppContext({
      cacheFilePath: join(dir, 'contacts.json'),
      settingsFilePath: join(dir, 'settings.json'),
      shortcuts: shortcuts(),
      importer,
      setAutostart: () => {},
    });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'phonebook-ctx-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('reports no-cache on a clean profile', () => {
    expect(makeContext().initialize()).toBe('no-cache');
  });

  it('reports corrupt-cache for an unparseable cache file', () => {
    writeFileSync(join(dir, 'contacts.json'), '{not json', 'utf-8');
    expect(makeContext().initialize()).toBe('corrupt-cache');
  });

  it('reports ready and loads contacts when the cache is valid', async () => {
    const seeding = makeContext();
    seeding.initialize();
    await seeding.runImport(join(dir, 'book.xlsx'));

    const context = makeContext();
    expect(context.initialize()).toBe('ready');
    expect(context.contacts).toEqual(DEMO);
  });

  it('persists imported contacts and updates in-memory state', async () => {
    const context = makeContext();
    context.initialize();
    const result = await context.runImport(join(dir, 'book.xlsx'));
    expect(result).toEqual({
      ok: true,
      fileName: 'book.xlsx',
      sourcePath: join(dir, 'book.xlsx'),
      contactCount: 1,
    });
    expect(context.contacts).toEqual(DEMO);
    expect(context.settings.load().sourcePath).toBe(join(dir, 'book.xlsx'));
  });

  it('notifies subscribers after a successful import', async () => {
    const context = makeContext();
    const listener = vi.fn();
    context.initialize();
    context.onContactsChanged(listener);
    await context.runImport(join(dir, 'book.xlsx'));
    expect(listener).toHaveBeenCalledWith(DEMO);
  });

  it('treats an import that yields zero contacts as a failure and keeps the old cache', async () => {
    const context = makeContext();
    context.initialize();
    await context.runImport(join(dir, 'book.xlsx'));

    const emptyImport = await context.runImport(join(dir, 'empty.xlsx'), async () => []);
    expect(emptyImport.ok).toBe(false);
    expect(context.contacts).toEqual(DEMO);
  });

  it('returns an error result when the importer throws', async () => {
    const context = makeContext(async () => {
      throw new Error('Файл не найден');
    });
    context.initialize();
    const result = await context.runImport(join(dir, 'missing.xlsx'));
    expect(result).toEqual({ ok: false, error: 'Файл не найден' });
  });

  it('resolves to a failure and keeps previous state when the settings write fails', async () => {
    const seeding = makeContext();
    seeding.initialize();
    await seeding.runImport(join(dir, 'book.xlsx'));

    // Заставляем SettingsStore.save() бросить: подкладываем директорию туда,
    // где ожидается файл настроек.
    const settingsFilePath = join(dir, 'settings.json');
    rmSync(settingsFilePath, { force: true });
    mkdirSync(settingsFilePath);

    const context = new AppContext({
      cacheFilePath: join(dir, 'contacts.json'),
      settingsFilePath,
      shortcuts: shortcuts(),
      importer: async () => DEMO,
      setAutostart: () => {},
    });
    context.initialize();
    const listener = vi.fn();
    context.onContactsChanged(listener);

    const NEW: Contact[] = [
      { id: 'b', fullName: 'Петров Пётр', position: '', division: '', department: '', phones: [] },
    ];

    await expect(context.runImport(join(dir, 'book2.xlsx'), async () => NEW)).resolves.toMatchObject(
      { ok: false }
    );
    expect(context.contacts).toEqual(DEMO);
    expect(listener).not.toHaveBeenCalled();

    // Настройки пишутся раньше кэша, поэтому их сбой не должен успеть
    // тронуть кэш-файл: на диске всё ещё должен лежать прежний импорт.
    expect(context.repository.load()).toEqual({ status: 'ok', contacts: DEMO });
  });

  it('resolves to a failure and keeps previous state when the cache write fails', async () => {
    const seeding = makeContext();
    seeding.initialize();
    await seeding.runImport(join(dir, 'book.xlsx'));

    // ContactRepository.save() пишет во временный файл `<cacheFilePath>.tmp`
    // перед rename, поэтому подкладываем директорию именно туда: сам
    // кэш-файл остаётся нетронутым и валидным, а запись отказывает.
    const cacheFilePath = join(dir, 'contacts.json');
    mkdirSync(`${cacheFilePath}.tmp`);

    const context = new AppContext({
      cacheFilePath,
      settingsFilePath: join(dir, 'settings.json'),
      shortcuts: shortcuts(),
      importer: async () => DEMO,
      setAutostart: () => {},
    });
    expect(context.initialize()).toBe('ready');
    const listener = vi.fn();
    context.onContactsChanged(listener);

    const NEW: Contact[] = [
      { id: 'b', fullName: 'Петров Пётр', position: '', division: '', department: '', phones: [] },
    ];

    const result = await context.runImport(join(dir, 'book2.xlsx'), async () => NEW);
    expect(result.ok).toBe(false);
    expect(context.contacts).toEqual(DEMO);
    expect(listener).not.toHaveBeenCalled();
  });
});

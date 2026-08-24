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
      manualContactsFilePath: join(dir, 'manual-contacts.json'),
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
      duplicates: [],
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
      manualContactsFilePath: join(dir, 'manual-contacts.json'),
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

  it('adds a manual contact, persists it and publishes the whole book', async () => {
    const context = makeContext();
    context.initialize();
    await context.runImport(join(dir, 'book.xlsx'));

    const listener = vi.fn();
    context.onContactsChanged(listener);

    const result = context.addContact({
      fullName: '  Петров   Пётр ',
      position: 'Слесарь',
      division: 'Новое подразделение',
      department: '',
      phones: [
        { label: '', number: ' 12-34 ' },
        { label: 'Мобильный', number: '' },
      ],
    });

    expect(result.ok).toBe(true);
    const added = result.ok ? result.contact : null;
    expect(added).toMatchObject({
      fullName: 'Петров Пётр',
      position: 'Слесарь',
      division: 'Новое подразделение',
      department: '',
      // Номер без подписи получает подпись по умолчанию, строка без номера
      // выброшена как незаполненная.
      phones: [{ label: 'Телефон', number: '12-34' }],
    });
    expect(context.contacts).toEqual([...DEMO, added]);
    expect(listener).toHaveBeenCalledWith([...DEMO, added]);
  });

  it('rejects a contact without a name and writes nothing', () => {
    const context = makeContext();
    context.initialize();
    const result = context.addContact({ fullName: '   ', phones: [] });
    expect(result).toEqual({ ok: false, error: 'Укажите Ф.И.О.' });
    expect(context.contacts).toEqual([]);
    expect(context.manual.load()).toEqual([]);
  });

  it('keeps manual contacts across a reimport that replaces the whole book', async () => {
    const context = makeContext();
    context.initialize();
    await context.runImport(join(dir, 'book.xlsx'));
    const added = context.addContact({ fullName: 'Петров Пётр', phones: [] });

    const NEW: Contact[] = [
      { id: 'c', fullName: 'Сидоров', position: '', division: '', department: '', phones: [] },
    ];
    await context.runImport(join(dir, 'book2.xlsx'), async () => NEW);

    const manual = added.ok ? added.contact : null;
    expect(context.contacts).toEqual([...NEW, manual]);

    // И после перезапуска: созданный вручную контакт лежит в своём файле, а не
    // в кэше книги, который переимпорт переписал целиком.
    const restarted = makeContext();
    restarted.initialize();
    expect(restarted.contacts).toEqual([...NEW, manual]);
  });

  it('flags freshly imported contacts that share a name with a manually added one', async () => {
    const context = makeContext();
    context.initialize();
    const added = context.addContact({ fullName: '  ПЕТРОВ   пётр ', phones: [] });
    expect(added.ok).toBe(true);
    const manual = added.ok ? added.contact : null;

    const IMPORTED: Contact[] = [
      { id: 'x', fullName: 'Иванов Иван', position: '', division: '', department: '', phones: [] },
      // Написание расходится с вручную введённым только регистром и «ё» —
      // должно всё равно засчитаться совпадением (та же нормализация, что у
      // поиска).
      { id: 'y', fullName: 'Петров Петр', position: 'Слесарь', division: '', department: '', phones: [] },
    ];
    const result = await context.runImport(join(dir, 'book.xlsx'), async () => IMPORTED);

    expect(result.ok).toBe(true);
    expect(result.ok && result.duplicates).toEqual([{ imported: IMPORTED[1], manual }]);
  });

  it('reports no duplicates when no manual contact shares a name with the import', async () => {
    const context = makeContext();
    context.initialize();
    context.addContact({ fullName: 'Уникальное Имя', phones: [] });

    const result = await context.runImport(join(dir, 'book.xlsx'));
    expect(result.ok && result.duplicates).toEqual([]);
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
      manualContactsFilePath: join(dir, 'manual-contacts.json'),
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

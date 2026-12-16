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

const PETROV: Contact = {
  id: 'b',
  fullName: 'Петров Пётр',
  position: '',
  division: '',
  department: '',
  phones: [],
};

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

  const importedContext = async (): Promise<AppContext> => {
    const context = makeContext();
    context.initialize();
    await context.runImport(join(dir, 'book.xlsx'));
    return context;
  };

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

    const emptyImport = await context.runImport(join(dir, 'empty.xlsx'), {
      importer: async () => [],
    });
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

    const NEW: Contact[] = [PETROV];

    await expect(
      context.runImport(join(dir, 'book2.xlsx'), { importer: async () => NEW })
    ).resolves.toMatchObject({ ok: false });
    expect(context.contacts).toEqual(DEMO);
    expect(listener).not.toHaveBeenCalled();

    // Настройки пишутся раньше кэша, поэтому их сбой не должен успеть
    // тронуть кэш-файл: на диске всё ещё должен лежать прежний импорт.
    expect(context.repository.load()).toEqual({
      status: 'ok',
      contacts: DEMO,
      changes: { overrides: [], deletedIds: [] },
    });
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

    const NEW: Contact[] = [PETROV];

    const result = await context.runImport(join(dir, 'book2.xlsx'), {
      importer: async () => NEW,
    });
    expect(result.ok).toBe(false);
    expect(context.contacts).toEqual(DEMO);
    expect(listener).not.toHaveBeenCalled();
  });

  describe('editing contacts', () => {
    it('updates a contact, notifies subscribers and persists the edit as an overlay', async () => {
      const context = await importedContext();
      const listener = vi.fn();
      context.onContactsChanged(listener);

      const edited: Contact = {
        ...DEMO[0],
        fullName: 'Иванов Иван Иванович',
        phones: [{ label: 'Внутренний', number: '99-99' }],
      };

      expect(context.updateContact(edited)).toEqual({ ok: true });
      expect(context.contacts).toEqual([edited]);
      expect(listener).toHaveBeenCalledWith([edited]);
      expect(context.hasLocalChanges).toBe(true);
      expect(context.localChangesCount).toBe(1);

      // Снимок импорта остаётся нетронутым — именно он понадобится, чтобы
      // «сбросить» правки при реимпорте.
      expect(context.repository.load()).toEqual({
        status: 'ok',
        contacts: DEMO,
        changes: { overrides: [edited], deletedIds: [] },
      });
    });

    it('trims user input before storing it', async () => {
      const context = await importedContext();

      expect(
        context.updateContact({
          ...DEMO[0],
          fullName: '  Иванов   Иван ',
          position: ' Бухгалтер ',
          phones: [{ label: ' Внутренний ', number: ' 12-46 ' }],
        })
      ).toEqual({ ok: true });

      expect(context.contacts[0]).toEqual({
        ...DEMO[0],
        fullName: 'Иванов Иван',
        position: 'Бухгалтер',
        phones: [{ label: 'Внутренний', number: '12-46' }],
      });
    });

    it('rejects an edit without a full name and leaves the contact untouched', async () => {
      const context = await importedContext();

      expect(context.updateContact({ ...DEMO[0], fullName: '   ' })).toEqual({
        ok: false,
        error: 'Укажите ФИО',
      });
      expect(context.contacts).toEqual(DEMO);
      expect(context.hasLocalChanges).toBe(false);
    });

    it('rejects a malformed payload from IPC without throwing', async () => {
      const context = await importedContext();

      expect(context.updateContact({ id: 'a' } as Contact)).toEqual({
        ok: false,
        error: 'Некорректный контакт',
      });
      expect(context.contacts).toEqual(DEMO);
    });

    it('rejects an edit of a contact that is not in the book', async () => {
      const context = await importedContext();

      expect(context.updateContact({ ...DEMO[0], id: 'missing' })).toEqual({
        ok: false,
        error: 'Контакт не найден',
      });
      expect(context.contacts).toEqual(DEMO);
    });

    it('keeps the previous state when the cache write fails', async () => {
      const context = await importedContext();
      // Тот же приём, что и в тесте импорта: запись идёт через .tmp-файл.
      mkdirSync(join(dir, 'contacts.json.tmp'));

      const edited: Contact = { ...DEMO[0], fullName: 'Иванов Иван Иванович' };
      expect(context.updateContact(edited)).toMatchObject({ ok: false });
      expect(context.contacts).toEqual(DEMO);
      expect(context.hasLocalChanges).toBe(false);
    });

    it('restores edits from the cache after a restart', async () => {
      const context = await importedContext();
      const edited: Contact = { ...DEMO[0], position: 'Главный бухгалтер' };
      context.updateContact(edited);

      const reopened = makeContext();
      expect(reopened.initialize()).toBe('ready');
      expect(reopened.contacts).toEqual([edited]);
      expect(reopened.localChangesCount).toBe(1);
    });

    it('edits a manually added contact in its own file, not in the import cache', async () => {
      const context = await importedContext();
      const added = context.addContact({ fullName: 'Петров Пётр', phones: [] });
      if (!added.ok) {
        throw new Error(added.error);
      }

      const edited: Contact = { ...added.contact, position: 'Слесарь' };
      expect(context.updateContact(edited)).toEqual({ ok: true });

      expect(context.contacts).toEqual([...DEMO, edited]);
      expect(context.manual.load()).toEqual([edited]);
      // Кэш книги и слой правок не трогаются: ручной контакт живёт отдельно.
      expect(context.hasLocalChanges).toBe(false);
      expect(context.repository.load()).toEqual({
        status: 'ok',
        contacts: DEMO,
        changes: { overrides: [], deletedIds: [] },
      });
    });
  });

  describe('deleting contacts', () => {
    it('hides the contact, notifies subscribers and survives a restart', async () => {
      const context = await importedContext();
      const listener = vi.fn();
      context.onContactsChanged(listener);

      expect(context.deleteContact('a')).toEqual({ ok: true });
      expect(context.contacts).toEqual([]);
      expect(listener).toHaveBeenCalledWith([]);
      expect(context.hasLocalChanges).toBe(true);

      const reopened = makeContext();
      expect(reopened.initialize()).toBe('ready');
      expect(reopened.contacts).toEqual([]);
    });

    it('rejects an unknown id', async () => {
      const context = await importedContext();
      expect(context.deleteContact('missing')).toEqual({
        ok: false,
        error: 'Контакт не найден',
      });
      expect(context.contacts).toEqual(DEMO);
    });

    it('drops a previously stored edit when the contact is deleted', async () => {
      const context = await importedContext();
      context.updateContact({ ...DEMO[0], position: 'Главный бухгалтер' });
      context.deleteContact('a');

      expect(context.contacts).toEqual([]);
      expect(context.repository.load()).toEqual({
        status: 'ok',
        contacts: DEMO,
        changes: { overrides: [], deletedIds: ['a'] },
      });
    });

    it('deletes a manually added contact from its own file, not via deletedIds', async () => {
      const context = await importedContext();
      const added = context.addContact({ fullName: 'Петров Пётр', phones: [] });
      if (!added.ok) {
        throw new Error(added.error);
      }

      expect(context.deleteContact(added.contact.id)).toEqual({ ok: true });
      expect(context.contacts).toEqual(DEMO);
      expect(context.manual.load()).toEqual([]);
      expect(context.hasLocalChanges).toBe(false);

      // И после перезапуска контакт не возвращается.
      const reopened = makeContext();
      expect(reopened.initialize()).toBe('ready');
      expect(reopened.contacts).toEqual(DEMO);
    });
  });

  describe('reimport with local changes', () => {
    it('keeps edits by default and re-applies them to the fresh import', async () => {
      const context = await importedContext();
      const edited: Contact = { ...DEMO[0], position: 'Главный бухгалтер' };
      context.updateContact(edited);

      const fresh: Contact[] = [{ ...DEMO[0], position: 'Бухгалтер' }];
      const result = await context.runImport(join(dir, 'book.xlsx'), {
        importer: async () => fresh,
      });

      expect(result.ok).toBe(true);
      expect(context.contacts).toEqual([edited]);
      expect(context.hasLocalChanges).toBe(true);
    });

    it('keeps deletions by default', async () => {
      const context = await importedContext();
      context.deleteContact('a');

      await context.runImport(join(dir, 'book.xlsx'), { importer: async () => DEMO });

      expect(context.contacts).toEqual([]);
      expect(context.localChangesCount).toBe(1);
    });

    it('drops local changes when the user chooses to reset them', async () => {
      const context = await importedContext();
      context.updateContact({ ...DEMO[0], position: 'Главный бухгалтер' });

      const fresh: Contact[] = [{ ...DEMO[0], position: 'Бухгалтер' }];
      await context.runImport(join(dir, 'book.xlsx'), {
        importer: async () => fresh,
        keepLocalChanges: false,
      });

      expect(context.contacts).toEqual(fresh);
      expect(context.hasLocalChanges).toBe(false);
      expect(context.repository.load()).toEqual({
        status: 'ok',
        contacts: fresh,
        changes: { overrides: [], deletedIds: [] },
      });
    });

    it('prunes edits whose contact disappeared from the new book', async () => {
      const context = await importedContext();
      context.updateContact({ ...DEMO[0], position: 'Главный бухгалтер' });

      await context.runImport(join(dir, 'book.xlsx'), { importer: async () => [PETROV] });

      expect(context.contacts).toEqual([PETROV]);
      expect(context.hasLocalChanges).toBe(false);
    });

    it('prunes deletions whose contact disappeared from the new book', async () => {
      const context = await importedContext();
      context.deleteContact('a');

      await context.runImport(join(dir, 'book.xlsx'), { importer: async () => [PETROV] });

      expect(context.contacts).toEqual([PETROV]);
      expect(context.hasLocalChanges).toBe(false);
    });
  });
});

import { randomUUID } from 'crypto';
import { basename } from 'path';
import { ContactRepository, noContactChanges, type ContactChanges } from './contact-repository';
import { ManualContactStore } from './manual-contact-store';
import { SettingsStore, type AutostartSetter } from './settings-store';
import { HotkeyService, type ShortcutApi } from './hotkey-service';
import { normalizeContactDraft, validateContactDraft } from '../shared/contact-draft';
import { findManualDuplicates } from '../shared/duplicate-contacts';
import { sanitizeContact, contactValidationError, type Contact } from '../shared/contact';
import type { AddContactResult, ImportResult, SaveResult } from '../shared/ipc';

export type InitState = 'no-cache' | 'corrupt-cache' | 'ready';

export type Importer = (path: string) => Promise<Contact[]>;

export interface ImportOptions {
  importer?: Importer;
  /**
   * Сохранять ли ручные правки и удаления при импорте. `undefined` означает
   * «сохранять»: молча стирать введённое пользователем нельзя, а спросить его
   * обязана вызывающая сторона — у неё есть окно, к которому привязать диалог.
   */
  keepLocalChanges?: boolean;
}

export interface AppContextOptions {
  cacheFilePath: string;
  settingsFilePath: string;
  manualContactsFilePath: string;
  shortcuts: ShortcutApi;
  importer: Importer;
  setAutostart?: AutostartSetter;
}

export class AppContext {
  readonly repository: ContactRepository;
  readonly manual: ManualContactStore;
  readonly settings: SettingsStore;
  readonly hotkeys: HotkeyService;

  /** Снимок импорта — то, что пришло из файла, без ручных правок. */
  private importedContacts: Contact[] = [];
  private manualContacts: Contact[] = [];
  private overrides = new Map<string, Contact>();
  private deletedIds = new Set<string>();
  private loadedContacts: Contact[] = [];
  private listeners: ((contacts: Contact[]) => void)[] = [];
  private readonly importer: Importer;

  constructor(options: AppContextOptions) {
    this.repository = new ContactRepository(options.cacheFilePath);
    this.manual = new ManualContactStore(options.manualContactsFilePath);
    this.settings = new SettingsStore(options.settingsFilePath, options.setAutostart);
    this.hotkeys = new HotkeyService(options.shortcuts);
    this.importer = options.importer;
  }

  /**
   * Книга целиком: импортированное (с наложенными правками) плюс добавленное
   * руками. Оба источника равноправны для поиска, но хранятся раздельно —
   * см. ManualContactStore.
   */
  get contacts(): Contact[] {
    return this.loadedContacts;
  }

  get hasLocalChanges(): boolean {
    return this.overrides.size > 0 || this.deletedIds.size > 0;
  }

  get localChangesCount(): number {
    return this.overrides.size + this.deletedIds.size;
  }

  initialize(): InitState {
    // Контакты, созданные руками, читаются независимо от состояния кэша: они не
    // выводятся из файла-источника, и повреждённый кэш книги не повод их
    // потерять.
    this.manualContacts = this.manual.load();
    this.loadedContacts = [...this.manualContacts];

    const result = this.repository.load();
    if (result.status !== 'ok') {
      return result.status === 'empty' ? 'no-cache' : 'corrupt-cache';
    }

    this.importedContacts = result.contacts;
    this.overrides = indexById(result.changes.overrides);
    this.deletedIds = new Set(result.changes.deletedIds);
    this.rebuildContacts();
    return 'ready';
  }

  /**
   * Добавляет контакт, созданный руками. Черновик приходит из окна формы через
   * IPC, поэтому нормализуется и проверяется здесь, а не только на стороне
   * рендерера: на диск не должно попадать то, что потом не пройдёт isContact()
   * при чтении.
   */
  addContact(draft: unknown): AddContactResult {
    const normalized = normalizeContactDraft(draft);
    const invalid = validateContactDraft(normalized);
    if (invalid !== null) {
      return { ok: false, error: invalid };
    }

    // Идентификатор случайный, а не хэш содержимого, как у импортированных
    // (см. buildId в phonebook-sheet.ts): двух одинаковых людей вручную никто
    // не заводит, зато случайный id гарантированно не столкнётся ни с чужим
    // хэшем, ни с уже добавленной записью.
    const contact: Contact = { id: `manual-${randomUUID()}`, ...normalized };
    const next = [...this.manualContacts, contact];

    try {
      this.manual.save(next);
    } catch (error) {
      // Запись не удалась — в памяти тоже ничего не меняем: иначе контакт был
      // бы виден в поиске до перезапуска и бесследно исчез после него.
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }

    this.manualContacts = next;
    this.rebuildContacts();
    this.notify();

    return { ok: true, contact };
  }

  onContactsChanged(cb: (contacts: Contact[]) => void): void {
    this.listeners.push(cb);
  }

  /**
   * Правка существующего контакта. Импортированный контакт уходит в наложенный
   * слой кэша — снимок импорта остаётся прежним, это и позволяет при следующем
   * реимпорте сохранить правку или сбросить её одним решением пользователя.
   * Контакт, заведённый руками, переписывается в своём файле: импорт его всё
   * равно не заменит.
   */
  updateContact(contact: Contact): SaveResult {
    // Форма приходит через IPC, где тип не проверяется: без этой защиты
    // кривой объект уронил бы sanitizeContact() на contact.phones.
    if (!contact || typeof contact !== 'object' || !Array.isArray(contact.phones)) {
      return { ok: false, error: 'Некорректный контакт' };
    }
    const cleaned = sanitizeContact(contact);
    const error = contactValidationError(cleaned);
    if (error) {
      return { ok: false, error };
    }
    if (!this.loadedContacts.some((entry) => entry.id === cleaned.id)) {
      return { ok: false, error: 'Контакт не найден' };
    }

    const manualIndex = this.manualContacts.findIndex((entry) => entry.id === cleaned.id);
    if (manualIndex !== -1) {
      const nextManual = this.manualContacts.map((entry, index) =>
        index === manualIndex ? cleaned : entry
      );
      try {
        this.manual.save(nextManual);
      } catch (saveError) {
        return { ok: false, error: errorMessage(saveError) };
      }
      this.manualContacts = nextManual;
      this.rebuildContacts();
      this.notify();
      return { ok: true };
    }

    const overrides = new Map(this.overrides);
    overrides.set(cleaned.id, cleaned);
    const deletedIds = new Set(this.deletedIds);
    deletedIds.delete(cleaned.id);
    return this.commit(this.importedContacts, overrides, deletedIds);
  }

  deleteContact(id: string): SaveResult {
    if (typeof id !== 'string' || !this.loadedContacts.some((entry) => entry.id === id)) {
      return { ok: false, error: 'Контакт не найден' };
    }

    const manualIndex = this.manualContacts.findIndex((entry) => entry.id === id);
    if (manualIndex !== -1) {
      const nextManual = this.manualContacts.filter((entry) => entry.id !== id);
      try {
        this.manual.save(nextManual);
      } catch (saveError) {
        return { ok: false, error: errorMessage(saveError) };
      }
      this.manualContacts = nextManual;
      this.rebuildContacts();
      this.notify();
      return { ok: true };
    }

    const overrides = new Map(this.overrides);
    overrides.delete(id);
    const deletedIds = new Set(this.deletedIds);
    deletedIds.add(id);
    return this.commit(this.importedContacts, overrides, deletedIds);
  }

  /**
   * Второй аргумент исторически был импортёром (`runImport(path, importer)`);
   * оставляем эту форму рядом с объектом опций, чтобы не ломать существующие
   * вызовы и тестовый крючок e2e.
   */
  async runImport(
    sourcePath: string,
    importerOrOptions?: Importer | ImportOptions
  ): Promise<ImportResult> {
    const options: ImportOptions =
      typeof importerOrOptions === 'function'
        ? { importer: importerOrOptions }
        : (importerOrOptions ?? {});
    const run = options.importer ?? this.importer;
    let imported: Contact[];
    try {
      imported = await run(sourcePath);
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }

    if (imported.length === 0) {
      return { ok: false, error: 'В файле не найдено ни одного контакта' };
    }

    const keepLocalChanges = options.keepLocalChanges ?? true;
    const changes = keepLocalChanges
      ? pruneLocalChanges(imported, this.overrides, this.deletedIds)
      : noContactChanges();
    const overrides = indexById(changes.overrides);
    const deletedIds = new Set(changes.deletedIds);
    const nextContacts = applyLocalChanges(imported, overrides, deletedIds);

    // Настройки пишутся раньше кэша. При обратном порядке сбой записи настроек
    // оставлял бы в кэше УЖЕ новые контакты, и следующий initialize() молча
    // подхватил бы импорт, о провале которого пользователю сообщили. Сейчас
    // худший исход — sourcePath новой книги при старых контактах: на перезапуске
    // видна прежняя книга, а экран настроек предлагает переимпорт.
    try {
      const current = this.settings.load();
      this.settings.save({ ...current, sourcePath });
      this.repository.save(imported, sourcePath, changes);
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }

    // Дубли ищутся среди контактов, только что пришедших импортом, — против
    // тех, что уже заведены руками (а не наоборот): именно вручную заведённая
    // запись рискует оказаться избыточной теперь, когда тот же человек нашёлся
    // и в книге.
    const duplicates = findManualDuplicates(imported, this.manualContacts);

    this.importedContacts = imported;
    this.overrides = overrides;
    this.deletedIds = deletedIds;
    this.loadedContacts = [...nextContacts, ...this.manualContacts];
    this.notify();

    return {
      ok: true,
      fileName: basename(sourcePath),
      sourcePath,
      contactCount: imported.length,
      duplicates,
    };
  }

  /**
   * Сначала новый слой правок проверяется записью на диск, и только потом
   * становится состоянием в памяти: при отказе диска пользователь видит ошибку,
   * а список остаётся ровно таким, каким был до действия.
   */
  private commit(
    imported: Contact[],
    overrides: Map<string, Contact>,
    deletedIds: Set<string>
  ): SaveResult {
    const changes: ContactChanges = {
      overrides: [...overrides.values()],
      deletedIds: [...deletedIds],
    };
    const nextContacts = applyLocalChanges(imported, overrides, deletedIds);

    try {
      this.repository.save(imported, this.settings.load().sourcePath, changes);
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }

    this.importedContacts = imported;
    this.overrides = overrides;
    this.deletedIds = deletedIds;
    this.loadedContacts = [...nextContacts, ...this.manualContacts];
    this.notify();
    return { ok: true };
  }

  private rebuildContacts(): void {
    this.loadedContacts = [
      ...applyLocalChanges(this.importedContacts, this.overrides, this.deletedIds),
      ...this.manualContacts,
    ];
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.loadedContacts);
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function indexById(contacts: Contact[]): Map<string, Contact> {
  return new Map(contacts.map((contact) => [contact.id, contact]));
}

function applyLocalChanges(
  imported: Contact[],
  overrides: Map<string, Contact>,
  deletedIds: Set<string>
): Contact[] {
  return imported
    .filter((contact) => !deletedIds.has(contact.id))
    .map((contact) => overrides.get(contact.id) ?? contact);
}

/**
 * Правки и удаления, потерявшие свой контакт в новой книге, больше нечего
 * накладывать: держать их в кэше вечно — значит копить мусор, который
 * неожиданно всплывёт, если такой же контакт когда-нибудь вернётся в файл.
 */
function pruneLocalChanges(
  imported: Contact[],
  overrides: Map<string, Contact>,
  deletedIds: Set<string>
): ContactChanges {
  const importedIds = new Set(imported.map((contact) => contact.id));
  return {
    overrides: [...overrides.values()].filter((contact) => importedIds.has(contact.id)),
    deletedIds: [...deletedIds].filter((id) => importedIds.has(id)),
  };
}

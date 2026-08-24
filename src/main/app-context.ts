import { randomUUID } from 'crypto';
import { basename } from 'path';
import { ContactRepository } from './contact-repository';
import { ManualContactStore } from './manual-contact-store';
import { SettingsStore, type AutostartSetter } from './settings-store';
import { HotkeyService, type ShortcutApi } from './hotkey-service';
import { normalizeContactDraft, validateContactDraft } from '../shared/contact-draft';
import { findManualDuplicates } from '../shared/duplicate-contacts';
import type { Contact } from '../shared/contact';
import type { AddContactResult, ImportResult } from '../shared/ipc';

export type InitState = 'no-cache' | 'corrupt-cache' | 'ready';

export type Importer = (path: string) => Promise<Contact[]>;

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

  private importedContacts: Contact[] = [];
  private manualContacts: Contact[] = [];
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
   * Книга целиком: импортированное плюс добавленное руками. Оба источника
   * равноправны для поиска, но хранятся раздельно — см. ManualContactStore.
   */
  get contacts(): Contact[] {
    return [...this.importedContacts, ...this.manualContacts];
  }

  initialize(): InitState {
    // Контакты, созданные руками, читаются независимо от состояния кэша: они не
    // выводятся из файла-источника, и повреждённый кэш книги не повод их
    // потерять.
    this.manualContacts = this.manual.load();

    const result = this.repository.load();
    if (result.status === 'ok') {
      this.importedContacts = result.contacts;
      return 'ready';
    }
    return result.status === 'empty' ? 'no-cache' : 'corrupt-cache';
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
    this.publishContacts();

    return { ok: true, contact };
  }

  onContactsChanged(cb: (contacts: Contact[]) => void): void {
    this.listeners.push(cb);
  }

  async runImport(sourcePath: string, importer?: Importer): Promise<ImportResult> {
    const run = importer ?? this.importer;
    let imported: Contact[];
    try {
      imported = await run(sourcePath);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }

    if (imported.length === 0) {
      return { ok: false, error: 'В файле не найдено ни одного контакта' };
    }

    // Настройки пишутся раньше кэша. При обратном порядке сбой записи настроек
    // оставлял бы в кэше УЖЕ новые контакты, и следующий initialize() молча
    // подхватил бы импорт, о провале которого пользователю сообщили. Сейчас
    // худший исход — sourcePath новой книги при старых контактах: на перезапуске
    // видна прежняя книга, а экран настроек предлагает переимпорт.
    try {
      const current = this.settings.load();
      this.settings.save({ ...current, sourcePath });
      this.repository.save(imported, sourcePath);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }

    // Дубли ищутся среди контактов, только что пришедших импортом, — против
    // тех, что уже заведены руками (а не наоборот): именно вручную заведённая
    // запись рискует оказаться избыточной теперь, когда тот же человек нашёлся
    // и в книге.
    const duplicates = findManualDuplicates(imported, this.manualContacts);

    this.importedContacts = imported;
    this.publishContacts();

    return {
      ok: true,
      fileName: basename(sourcePath),
      sourcePath,
      contactCount: imported.length,
      duplicates,
    };
  }

  // Подписчикам всегда уходит книга целиком, а не только та её половина,
  // которая изменилась: иначе панель поиска после переимпорта потеряла бы
  // добавленные вручную контакты, а после добавления — импортированные.
  private publishContacts(): void {
    const contacts = this.contacts;
    for (const listener of this.listeners) {
      listener(contacts);
    }
  }
}

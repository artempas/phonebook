import { basename } from 'path';
import { ContactRepository } from './contact-repository';
import { SettingsStore, type AutostartSetter } from './settings-store';
import { HotkeyService, type ShortcutApi } from './hotkey-service';
import type { Contact } from '../shared/contact';
import type { ImportResult } from '../shared/ipc';

export type InitState = 'no-cache' | 'corrupt-cache' | 'ready';

export type Importer = (path: string) => Promise<Contact[]>;

export interface AppContextOptions {
  cacheFilePath: string;
  settingsFilePath: string;
  shortcuts: ShortcutApi;
  importer: Importer;
  setAutostart?: AutostartSetter;
}

export class AppContext {
  readonly repository: ContactRepository;
  readonly settings: SettingsStore;
  readonly hotkeys: HotkeyService;

  private loadedContacts: Contact[] = [];
  private listeners: ((contacts: Contact[]) => void)[] = [];
  private readonly importer: Importer;

  constructor(options: AppContextOptions) {
    this.repository = new ContactRepository(options.cacheFilePath);
    this.settings = new SettingsStore(options.settingsFilePath, options.setAutostart);
    this.hotkeys = new HotkeyService(options.shortcuts);
    this.importer = options.importer;
  }

  get contacts(): Contact[] {
    return this.loadedContacts;
  }

  initialize(): InitState {
    const result = this.repository.load();
    if (result.status === 'ok') {
      this.loadedContacts = result.contacts;
      return 'ready';
    }
    return result.status === 'empty' ? 'no-cache' : 'corrupt-cache';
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

    this.loadedContacts = imported;

    for (const listener of this.listeners) {
      listener(imported);
    }

    return {
      ok: true,
      fileName: basename(sourcePath),
      sourcePath,
      contactCount: imported.length,
    };
  }
}

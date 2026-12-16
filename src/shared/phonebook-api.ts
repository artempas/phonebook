import type { Contact, ContactDraft } from './contact';
import type { DuplicateContactPair } from './duplicate-contacts';
import type { Settings } from './settings';
import type { AddContactResult, ImportResult, SaveResult, SetupMode } from './ipc';

/**
 * Контракт моста между main и renderer. Живёт в shared, а не выводится через
 * `typeof api` из preload: renderer'у пришлось бы тянуть preload и вместе с
 * ним electron, чей `/// <reference types="node" />` возвращает в программу
 * все глобалы Node — включая `process`, которого в renderer'е нет.
 */
export interface PhonebookApi {
  getContacts(): Promise<Contact[]>;
  getSettings(): Promise<Settings>;
  saveSettings(settings: Settings): Promise<SaveResult>;
  pickSourceFile(): Promise<ImportResult>;
  reimport(): Promise<ImportResult>;
  updateContact(contact: Contact): Promise<SaveResult>;
  deleteContact(id: string): Promise<SaveResult>;
  tryHotkey(accelerator: string): Promise<boolean>;
  getSetupMode(): Promise<SetupMode>;
  /** Открывает окно нового контакта; fullName попадает в поле Ф.И.О. */
  openContactForm(fullName: string): void;
  /** Имя, с которым открыли окно формы: пустая строка, если его не задавали. */
  getContactFormName(): Promise<string>;
  addContact(draft: ContactDraft): Promise<AddContactResult>;
  /** Дубли, с которыми открыли окно возможных дублей после импорта. */
  getImportDuplicates(): Promise<DuplicateContactPair[]>;
  hide(): void;
  onContactsChanged(cb: (contacts: Contact[]) => void): void;
  onFocusAndSelect(cb: () => void): void;
}

import type { Contact } from './contact';
import type { DuplicateContactPair } from './duplicate-contacts';

export const IPC_CHANNELS = {
  getContacts: 'phonebook:getContacts',
  getSettings: 'phonebook:getSettings',
  saveSettings: 'phonebook:saveSettings',
  pickSourceFile: 'phonebook:pickSourceFile',
  reimport: 'phonebook:reimport',
  updateContact: 'phonebook:updateContact',
  deleteContact: 'phonebook:deleteContact',
  tryHotkey: 'phonebook:tryHotkey',
  getSetupMode: 'phonebook:getSetupMode',
  openContactForm: 'phonebook:openContactForm',
  getContactFormName: 'phonebook:getContactFormName',
  addContact: 'phonebook:addContact',
  getImportDuplicates: 'phonebook:getImportDuplicates',
  hide: 'phonebook:hide',
  contactsChanged: 'phonebook:contactsChanged',
  focusAndSelect: 'phonebook:focusAndSelect',
} as const;

export type ImportResult =
  | {
      ok: true;
      fileName: string;
      sourcePath: string;
      contactCount: number;
      duplicates: DuplicateContactPair[];
    }
  | { ok: false; error: string };

export type SaveResult = { ok: true } | { ok: false; error: string };

// Созданный контакт возвращается целиком, а не одним ok: у него уже есть
// присвоенный main идентификатор, и без него окно формы не смогло бы сказать,
// какая именно запись появилась в книге.
export type AddContactResult = { ok: true; contact: Contact } | { ok: false; error: string };

export type SetupMode = 'first-run' | 'settings';

/** Выбор пользователя, когда импорт затирает ручные правки книги. */
export type LocalChangesChoice = 'keep' | 'reset' | 'cancel';

/**
 * Отмена импорта на вопрос о ручных правках — не сбой, поэтому у вызывающих
 * сторон есть способ отличить её от настоящей ошибки и не пугать пользователя.
 */
export const IMPORT_CANCELLED_ERROR = 'Импорт отменён';

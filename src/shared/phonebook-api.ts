import type { Contact } from './contact';
import type { Settings } from './settings';
import type { ImportResult, SaveResult, SetupMode } from './ipc';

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
  tryHotkey(accelerator: string): Promise<boolean>;
  getSetupMode(): Promise<SetupMode>;
  hide(): void;
  onContactsChanged(cb: (contacts: Contact[]) => void): void;
  onFocusAndSelect(cb: () => void): void;
}

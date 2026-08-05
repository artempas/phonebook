export const IPC_CHANNELS = {
  getContacts: 'phonebook:getContacts',
  getSettings: 'phonebook:getSettings',
  saveSettings: 'phonebook:saveSettings',
  pickSourceFile: 'phonebook:pickSourceFile',
  reimport: 'phonebook:reimport',
  tryHotkey: 'phonebook:tryHotkey',
  getSetupMode: 'phonebook:getSetupMode',
  hide: 'phonebook:hide',
  contactsChanged: 'phonebook:contactsChanged',
  focusAndSelect: 'phonebook:focusAndSelect',
} as const;

export type ImportResult =
  | { ok: true; fileName: string; sourcePath: string; contactCount: number }
  | { ok: false; error: string };

export type SaveResult = { ok: true } | { ok: false; error: string };

export type SetupMode = 'first-run' | 'settings';

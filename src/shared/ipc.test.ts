import { describe, it, expect } from 'vitest';
import { IPC_CHANNELS } from './ipc';

describe('IPC_CHANNELS', () => {
  it('namespaces every channel under phonebook:', () => {
    for (const channel of Object.values(IPC_CHANNELS)) {
      expect(channel.startsWith('phonebook:')).toBe(true);
    }
  });

  it('has no duplicate channel names', () => {
    const values = Object.values(IPC_CHANNELS);
    expect(new Set(values).size).toBe(values.length);
  });

  it('covers every bridge method required by the design', () => {
    expect(Object.keys(IPC_CHANNELS).sort()).toEqual(
      [
        'addContact',
        'contactsChanged',
        'deleteContact',
        'focusAndSelect',
        'getContactFormName',
        'getContacts',
        'getImportDuplicates',
        'getSettings',
        'getSetupMode',
        'hide',
        'openContactForm',
        'pickSourceFile',
        'reimport',
        'saveSettings',
        'tryHotkey',
        'updateContact',
      ].sort()
    );
  });
});

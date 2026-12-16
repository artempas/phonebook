import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc';
import type { Contact, ContactDraft } from '../shared/contact';
import type { DuplicateContactPair } from '../shared/duplicate-contacts';
import type { Settings } from '../shared/settings';
import type { AddContactResult, ImportResult, SaveResult, SetupMode } from '../shared/ipc';
import type { PhonebookApi } from '../shared/phonebook-api';

const api: PhonebookApi = {
  getContacts: (): Promise<Contact[]> => ipcRenderer.invoke(IPC_CHANNELS.getContacts),
  getSettings: (): Promise<Settings> => ipcRenderer.invoke(IPC_CHANNELS.getSettings),
  saveSettings: (settings: Settings): Promise<SaveResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.saveSettings, settings),
  pickSourceFile: (): Promise<ImportResult> => ipcRenderer.invoke(IPC_CHANNELS.pickSourceFile),
  reimport: (): Promise<ImportResult> => ipcRenderer.invoke(IPC_CHANNELS.reimport),
  updateContact: (contact: Contact): Promise<SaveResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.updateContact, contact),
  deleteContact: (id: string): Promise<SaveResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.deleteContact, id),
  tryHotkey: (accelerator: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.tryHotkey, accelerator),
  getSetupMode: (): Promise<SetupMode> => ipcRenderer.invoke(IPC_CHANNELS.getSetupMode),
  openContactForm: (fullName: string): void => {
    ipcRenderer.send(IPC_CHANNELS.openContactForm, fullName);
  },
  getContactFormName: (): Promise<string> => ipcRenderer.invoke(IPC_CHANNELS.getContactFormName),
  addContact: (draft: ContactDraft): Promise<AddContactResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.addContact, draft),
  getImportDuplicates: (): Promise<DuplicateContactPair[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.getImportDuplicates),
  hide: (): void => {
    ipcRenderer.send(IPC_CHANNELS.hide);
  },
  onContactsChanged: (cb: (contacts: Contact[]) => void): void => {
    ipcRenderer.on(IPC_CHANNELS.contactsChanged, (_event, contacts: Contact[]) => cb(contacts));
  },
  onFocusAndSelect: (cb: () => void): void => {
    ipcRenderer.on(IPC_CHANNELS.focusAndSelect, () => cb());
  },
};

contextBridge.exposeInMainWorld('phonebook', api);

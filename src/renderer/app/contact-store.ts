import type { Contact } from '../../shared/contact';

export interface ContactSource {
  getContacts(): Promise<Contact[]>;
  onContactsChanged(cb: (contacts: Contact[]) => void): void;
}

export class ContactStore {
  private loaded = false;
  private items: Contact[] = [];
  private listeners: ((contacts: Contact[]) => void)[] = [];

  constructor(private readonly source: ContactSource) {
    this.source.onContactsChanged((contacts) => {
      this.items = contacts;
      for (const listener of this.listeners) {
        listener(contacts);
      }
    });
  }

  get contacts(): Contact[] {
    return this.items;
  }

  async load(): Promise<void> {
    if (this.loaded) {
      return;
    }
    this.loaded = true;
    this.items = await this.source.getContacts();
  }

  subscribe(cb: (contacts: Contact[]) => void): void {
    this.listeners.push(cb);
  }
}

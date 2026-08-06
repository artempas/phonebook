import type { Contact } from '../../shared/contact';

export interface ContactSource {
  getContacts(): Promise<Contact[]>;
  onContactsChanged(cb: (contacts: Contact[]) => void): void;
}

export class ContactStore {
  private loaded = false;
  private receivedPush = false;
  private items: Contact[] = [];
  private listeners: ((contacts: Contact[]) => void)[] = [];

  constructor(private readonly source: ContactSource) {
    this.source.onContactsChanged((contacts) => {
      this.receivedPush = true;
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
    const fetched = await this.source.getContacts();

    // Реимпорт мог случиться, пока начальная загрузка была в полёте. Тогда
    // подписчики уже получили свежие контакты, и присвоение затёрло бы их
    // старым снимком — молча, без повторного уведомления.
    if (!this.receivedPush) {
      this.items = fetched;
    }
  }

  subscribe(cb: (contacts: Contact[]) => void): void {
    this.listeners.push(cb);
  }
}

import { describe, it, expect, vi } from 'vitest';
import { ContactStore, type ContactSource } from './contact-store';
import type { Contact } from '../../shared/contact';

const A: Contact[] = [
  { id: 'a', fullName: 'Иванов Иван', position: '', division: '', department: '', phones: [] },
];
const B: Contact[] = [
  { id: 'b', fullName: 'Петров Пётр', position: '', division: '', department: '', phones: [] },
];

function source(initial: Contact[]): ContactSource & { fire(contacts: Contact[]): void } {
  let handler: ((contacts: Contact[]) => void) | null = null;
  return {
    getContacts: async () => initial,
    onContactsChanged: (cb) => {
      handler = cb;
    },
    fire: (contacts) => handler?.(contacts),
  };
}

describe('ContactStore', () => {
  it('starts empty before load', () => {
    expect(new ContactStore(source(A)).contacts).toEqual([]);
  });

  it('holds contacts after load', async () => {
    const store = new ContactStore(source(A));
    await store.load();
    expect(store.contacts).toEqual(A);
  });

  it('fetches contacts exactly once on repeated loads', async () => {
    const src = source(A);
    const spy = vi.spyOn(src, 'getContacts');
    const store = new ContactStore(src);
    await store.load();
    await store.load();
    expect(spy).toHaveBeenCalledOnce();
  });

  it('replaces contacts when the main process reports a change', async () => {
    const src = source(A);
    const store = new ContactStore(src);
    await store.load();
    src.fire(B);
    expect(store.contacts).toEqual(B);
  });

  it('notifies subscribers when contacts change', async () => {
    const src = source(A);
    const store = new ContactStore(src);
    const listener = vi.fn();
    await store.load();
    store.subscribe(listener);
    src.fire(B);
    expect(listener).toHaveBeenCalledWith(B);
  });
});

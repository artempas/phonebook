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

function controllableSource(): ContactSource & {
  fire(contacts: Contact[]): void;
  resolveGetContacts(contacts: Contact[]): void;
} {
  let handler: ((contacts: Contact[]) => void) | null = null;
  let resolveFetch: ((contacts: Contact[]) => void) | null = null;
  return {
    getContacts: () =>
      new Promise<Contact[]>((resolve) => {
        resolveFetch = resolve;
      }),
    onContactsChanged: (cb) => {
      handler = cb;
    },
    fire: (contacts) => handler?.(contacts),
    resolveGetContacts: (contacts) => resolveFetch?.(contacts),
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

  it('fetches contacts exactly once even when load is called concurrently', async () => {
    const src = source(A);
    const spy = vi.spyOn(src, 'getContacts');
    const store = new ContactStore(src);
    await Promise.all([store.load(), store.load()]);
    expect(spy).toHaveBeenCalledOnce();
  });

  it('does not clobber a push that arrived while the initial fetch was in flight', async () => {
    const src = controllableSource();
    const store = new ContactStore(src);
    const listener = vi.fn();
    store.subscribe(listener);

    const loadPromise = store.load();
    src.fire(B); // re-import completes before the initial fetch resolves
    src.resolveGetContacts(A); // the stale fetch resolves after the push
    await loadPromise;

    expect(store.contacts).toEqual(B);
    expect(listener).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledWith(B);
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

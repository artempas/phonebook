import type { PhonebookApi } from './preload';

declare global {
  interface Window {
    phonebook: PhonebookApi;
  }
}

export {};

import type { PhonebookApi } from '../shared/phonebook-api';

declare global {
  interface Window {
    phonebook: PhonebookApi;
  }
}

export {};

import type { ContactDraft, Phone } from './contact';

/** Подпись для номера, введённого без своей подписи. */
export const DEFAULT_PHONE_LABEL = 'Телефон';

/**
 * Приводит черновик из окна формы к тому виду, в котором контакт ложится рядом
 * с импортированными: лишние пробелы схлопнуты, незаполненные строки телефонов
 * выброшены.
 *
 * Принимает unknown, а не ContactDraft: между формой и хранилищем лежит IPC, и
 * на стороне main у пришедшего значения нет никаких гарантий типа — ровно та же
 * оборона, что в SettingsStore.load() для настроек с диска.
 */
export function normalizeContactDraft(value: unknown): ContactDraft {
  const record = asRecord(value);
  return {
    fullName: collapseSpaces(record.fullName),
    position: collapseSpaces(record.position),
    division: collapseSpaces(record.division),
    department: collapseSpaces(record.department),
    phones: normalizePhones(record.phones),
  };
}

/**
 * Сообщение об ошибке для НОРМАЛИЗОВАННОГО черновика или null, если он годен.
 * Порядок важен: без нормализации ФИО из одних пробелов прошло бы проверку.
 */
export function validateContactDraft(draft: ContactDraft): string | null {
  if (draft.fullName.length === 0) {
    return 'Укажите Ф.И.О.';
  }
  return null;
}

function normalizePhones(value: unknown): Phone[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const phones: Phone[] = [];
  for (const entry of value) {
    const record = asRecord(entry);
    // Сам номер не приводится к общему виду: в справочнике рядом живут
    // внутренние «6-28» и городские «(495) 840-24-27» — единый формат потерял
    // бы смысл записи (та же причина, что в phonebook-sheet.ts).
    const number = collapseSpaces(record.number);
    if (number.length === 0) {
      // Строка без номера — незаполненная, а не ошибочная: форма всегда держит
      // одну пустую строку наготове, и она не должна мешать сохранению.
      continue;
    }
    phones.push({ label: collapseSpaces(record.label) || DEFAULT_PHONE_LABEL, number });
  }
  return phones;
}

function asRecord(value: unknown): Record<string, unknown> {
  return (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
}

function collapseSpaces(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

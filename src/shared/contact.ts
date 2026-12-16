export interface Phone {
  label: string;
  number: string;
}

export interface Contact {
  id: string;
  fullName: string;
  position: string;
  division: string;
  department: string;
  phones: Phone[];
}

/**
 * Контакт до сохранения. Идентификатор в черновик не входит: его назначает та
 * сторона, которая пишет контакт на диск и одна знает про уже занятые id.
 */
export type ContactDraft = Omit<Contact, 'id'>;

/** Схлопывает повторные пробелы и обрезает края у пользовательского ввода. */
export function cleanText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Приводит контакт к виду, который можно писать в кэш: текстовые поля без
 * случайных двойных пробелов, телефоны без полностью пустых строк. Пустой
 * телефон, у которого заполнена только метка, сохраняется — это осмысленная
 * запись на будущее, а вот строка из двух пробелов — нет.
 */
export function sanitizeContact(contact: Contact): Contact {
  return {
    id: contact.id,
    fullName: cleanText(contact.fullName),
    position: cleanText(contact.position),
    division: cleanText(contact.division),
    department: cleanText(contact.department),
    phones: contact.phones
      .map((phone) => ({ label: cleanText(phone.label), number: cleanText(phone.number) }))
      .filter((phone) => phone.label.length > 0 || phone.number.length > 0),
  };
}

/**
 * Единственное обязательное поле контакта — ФИО: без него контакт нечем
 * искать, и импорт такие строки отбрасывает. Редактор обязан вести себя так же.
 */
export function contactValidationError(contact: Contact): string | null {
  if (typeof contact.id !== 'string' || contact.id.length === 0) {
    return 'Некорректный контакт';
  }
  if (cleanText(contact.fullName).length === 0) {
    return 'Укажите ФИО';
  }
  return null;
}

/**
 * Проверка формы записи, прочитанной с диска. Живёт рядом с самим типом,
 * потому что контакты лежат в двух разных файлах — импортированный кэш и
 * созданные вручную, — и обе стороны обязаны одинаково отвечать на вопрос
 * «это вообще контакт?».
 *
 * Телефоны проверяются поштучно: без этого запись с `{label: 'x'}` без номера
 * прошла бы проверку и уронила рендерер на `phone.number`.
 */
export function isContact(value: unknown): value is Contact {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.fullName === 'string' &&
    typeof entry.position === 'string' &&
    typeof entry.division === 'string' &&
    typeof entry.department === 'string' &&
    Array.isArray(entry.phones) &&
    entry.phones.every(
      (phone) =>
        typeof phone === 'object' &&
        phone !== null &&
        typeof (phone as Record<string, unknown>).label === 'string' &&
        typeof (phone as Record<string, unknown>).number === 'string'
    )
  );
}

import type { Contact } from '../../shared/contact';
import { DEFAULT_PHONE_LABEL } from '../../shared/contact-draft';
import { normalizeText } from '../search/search.service';

/**
 * Подсказки для полей нового контакта. Все они выводятся из уже загруженной
 * книги, а не из отдельного справочника: подразделения и отделы существуют
 * ровно постольку, поскольку в них кто-то числится, и заводить для них
 * собственное хранилище значило бы поддерживать второй список того же самого.
 *
 * Ни один из списков не ограничивает ввод: пользователь вправе вписать
 * подразделение, которого в книге ещё нет.
 */

/** Подписи телефонов, встречающиеся в справочниках, — на случай пустой книги. */
const FALLBACK_PHONE_LABELS = ['Внутренний', 'Городской', 'Мобильный', 'Факс', DEFAULT_PHONE_LABEL];

export function divisionOptions(contacts: Contact[]): string[] {
  return uniqueSorted(contacts.map((contact) => contact.division));
}

/**
 * Отделы: сначала те, что встречаются в выбранном подразделении, следом
 * остальные. Именно порядок, а не фильтр — подразделение может быть новым или
 * набранным с опечаткой, и жёсткая фильтрация оставила бы список пустым, скрыв
 * от пользователя вообще все существующие отделы.
 */
export function departmentOptions(contacts: Contact[], division: string): string[] {
  const all = uniqueSorted(contacts.map((contact) => contact.department));
  const key = normalizeText(division);
  if (key.length === 0) {
    return all;
  }

  const own = new Set(
    contacts
      .filter((contact) => normalizeText(contact.division) === key)
      .map((contact) => normalizeText(contact.department))
  );
  return [
    ...all.filter((department) => own.has(normalizeText(department))),
    ...all.filter((department) => !own.has(normalizeText(department))),
  ];
}

export function phoneLabelOptions(contacts: Contact[]): string[] {
  return uniqueSorted([
    ...contacts.flatMap((contact) => contact.phones.map((phone) => phone.label)),
    ...FALLBACK_PHONE_LABELS,
  ]);
}

/**
 * Подсказки, подходящие к уже набранному тексту. Сравнение той же
 * нормализацией, что и поиск, — иначе «бухгалтерия» не нашла бы «Бухгалтерию»,
 * а «королев» — «Королёв».
 */
export function filterOptions(options: string[], query: string): string[] {
  const needle = normalizeText(query);
  if (needle.length === 0) {
    return options;
  }
  return options.filter((option) => normalizeText(option).includes(needle));
}

/**
 * Непустые значения без повторов, по алфавиту. Повторы считаются по
 * нормализованному виду, но в списке остаётся написание из книги: показывать
 * пользователю «бухгалтерия» вместо «Бухгалтерия» незачем.
 */
function uniqueSorted(values: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const value of values) {
    const key = normalizeText(value);
    if (key.length === 0 || seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(value.trim());
  }
  return unique.sort((a, b) => a.localeCompare(b, 'ru'));
}

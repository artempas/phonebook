import type { Contact } from '../../shared/contact';
import { DEFAULT_PHONE_LABEL } from '../../shared/contact-draft';
import { matchTier, normalizeText, tokenize } from '../search/search.service';

/** Сколько похожих контактов показывать под полем ФИО. */
const MAX_NAME_MATCHES = 5;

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
 * Уже существующие контакты, чьё ФИО похоже на набираемое, — чтобы было видно,
 * что заводимый контакт может оказаться дублем. Ищет тем же алгоритмом, что и
 * панель поиска (matchTier: начало слова, подстрока, потом с одной опечаткой),
 * но только по полю ФИО: остальные поля искали бы совпадение не по имени,
 * которое здесь набирают, а по чему угодно ещё.
 */
export function matchingContactsByName(contacts: Contact[], fullName: string): Contact[] {
  const tokens = tokenize(fullName);
  if (tokens.length === 0) {
    return [];
  }

  const scored: { contact: Contact; score: number }[] = [];
  for (const contact of contacts) {
    let total = 0;
    let allTokensMatched = true;
    for (const token of tokens) {
      const result = matchTier(token, contact.fullName);
      if (!result) {
        allTokensMatched = false;
        break;
      }
      total += result.tier;
    }
    if (allTokensMatched) {
      scored.push({ contact, score: total });
    }
  }

  scored.sort(
    (a, b) => b.score - a.score || a.contact.fullName.localeCompare(b.contact.fullName, 'ru')
  );
  return scored.slice(0, MAX_NAME_MATCHES).map((entry) => entry.contact);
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

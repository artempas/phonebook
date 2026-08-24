import type { Contact } from './contact';
import { normalizeText } from './text';

export interface DuplicateContactPair {
  /** Контакт, который только что принёс импорт. */
  imported: Contact;
  /** Уже существующий контакт, заведённый руками, под тем же именем. */
  manual: Contact;
}

/**
 * Контакты из свежего импорта, которые называются так же, как уже кем-то
 * заведённый вручную контакт. Сравнение только по ФИО (та же нормализация,
 * что у поиска: регистр и «ё» не важны) — должность и подразделение у одного
 * и того же человека вполне могут разойтись между тем, что вписали вручную, и
 * тем, что оказалось в книге.
 *
 * Совпадение по имени — эвристика, а не гарантия того, что это один и тот же
 * человек: однофамильцы дадут ложное срабатывание. Это осознанный компромисс
 * — надёжнее сравнивать нечем, а книга не поставляет более устойчивого
 * идентификатора личности.
 */
export function findManualDuplicates(
  imported: Contact[],
  manual: Contact[]
): DuplicateContactPair[] {
  const pairs: DuplicateContactPair[] = [];
  for (const candidate of manual) {
    const key = normalizeText(candidate.fullName);
    if (key.length === 0) {
      continue;
    }
    const match = imported.find((contact) => normalizeText(contact.fullName) === key);
    if (match) {
      pairs.push({ imported: match, manual: candidate });
    }
  }
  return pairs;
}

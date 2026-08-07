import type { Contact } from '../../shared/contact';
import { normalizeText } from '../search/search.service';

export interface MetaSegment {
  field: 'position' | 'division' | 'department';
  text: string;
}

const INTERNAL_LABEL = 'внутренний';

/**
 * Номер для свёрнутой строки. Метка сравнивается той же нормализацией, что и
 * поиск, — иначе «ВНУТРЕННИЙ» из чужого файла не совпал бы с ожидаемым.
 */
export function primaryPhone(contact: Contact): string | null {
  const internal = contact.phones.find((phone) => normalizeText(phone.label) === INTERNAL_LABEL);
  if (internal) {
    return internal.number;
  }
  return contact.phones[0]?.number ?? null;
}

/**
 * Непустые поля пути в оргструктуре по порядку. Шаблон ставит разделители
 * между сегментами, поэтому пустое поле не должно доходить до него: иначе на
 * экране остаётся висящая точка.
 */
export function metaSegments(contact: Contact): MetaSegment[] {
  const all: MetaSegment[] = [
    { field: 'position', text: contact.position },
    { field: 'division', text: contact.division },
    { field: 'department', text: contact.department },
  ];
  return all.filter((segment) => segment.text.length > 0);
}

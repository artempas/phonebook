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

/**
 * Проверка формы записи, прочитанной с диска. Живёт рядом с самим типом,
 * потому что контакты лежат в двух разных файлах — импортированный кэш и
 * созданные вручную, — и обе стороны обязаны одинаково отвечать на вопрос
 * «это вообще контакт?».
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
    Array.isArray(entry.phones)
  );
}

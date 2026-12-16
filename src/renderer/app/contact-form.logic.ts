import {
  contactValidationError,
  sanitizeContact,
  type Contact,
  type Phone,
} from '../../shared/contact';

/**
 * Черновик формы правки. Живёт отдельно от Contact, потому что пустое поле
 * ФИО — нормальное промежуточное состояние ввода, а Contact с пустым именем
 * невалиден и в кэш попасть не должен.
 */
export interface ContactForm {
  id: string;
  fullName: string;
  position: string;
  division: string;
  department: string;
  phones: Phone[];
}

export type EditableField = 'fullName' | 'position' | 'division' | 'department';

export function formFromContact(contact: Contact): ContactForm {
  return {
    id: contact.id,
    fullName: contact.fullName,
    position: contact.position,
    division: contact.division,
    department: contact.department,
    // Копия массива: правка черновика не должна менять контакт в сторе до
    // сохранения — иначе отмена правки не откатила бы уже показанные данные.
    phones: contact.phones.map((phone) => ({ ...phone })),
  };
}

export function withField(form: ContactForm, field: EditableField, value: string): ContactForm {
  return { ...form, [field]: value };
}

export function withPhone(form: ContactForm, index: number, field: keyof Phone, value: string): ContactForm {
  return {
    ...form,
    phones: form.phones.map((phone, current) =>
      current === index ? { ...phone, [field]: value } : phone
    ),
  };
}

export function withAddedPhone(form: ContactForm): ContactForm {
  return { ...form, phones: [...form.phones, { label: '', number: '' }] };
}

export function withRemovedPhone(form: ContactForm, index: number): ContactForm {
  return { ...form, phones: form.phones.filter((_, current) => current !== index) };
}

/** То, что уйдёт в main: пробелы схлопнуты, полностью пустые телефоны убраны. */
export function formToContact(form: ContactForm): Contact {
  return sanitizeContact(form);
}

export function formValidationError(form: ContactForm): string | null {
  return contactValidationError(formToContact(form));
}

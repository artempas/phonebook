import { describe, it, expect } from 'vitest';
import {
  formFromContact,
  formToContact,
  formValidationError,
  withAddedPhone,
  withField,
  withPhone,
  withRemovedPhone,
} from './contact-form.logic';
import type { Contact } from '../../shared/contact';

const CONTACT: Contact = {
  id: 'a',
  fullName: 'Иванов Иван',
  position: 'Бухгалтер',
  division: 'Административная дирекция',
  department: 'Бухгалтерия',
  phones: [
    { label: 'Внутренний', number: '12-46' },
    { label: 'Мобильный', number: '+7 900 765-43-21' },
  ],
};

describe('contact form logic', () => {
  it('copies a contact into a draft', () => {
    expect(formFromContact(CONTACT)).toEqual(CONTACT);
  });

  it('does not share the phones array with the source contact', () => {
    const form = formFromContact(CONTACT);
    form.phones[0].number = '00-00';
    expect(CONTACT.phones[0].number).toBe('12-46');
  });

  it('updates a text field without mutating the previous draft', () => {
    const form = formFromContact(CONTACT);
    const next = withField(form, 'position', 'Главный бухгалтер');

    expect(next.position).toBe('Главный бухгалтер');
    expect(form.position).toBe('Бухгалтер');
  });

  it('updates one phone without touching the others', () => {
    const form = formFromContact(CONTACT);
    const next = withPhone(form, 1, 'number', '00-00');

    expect(next.phones).toEqual([
      { label: 'Внутренний', number: '12-46' },
      { label: 'Мобильный', number: '00-00' },
    ]);
    expect(form.phones[1].number).toBe('+7 900 765-43-21');
  });

  it('appends an empty phone row', () => {
    const next = withAddedPhone(formFromContact(CONTACT));
    expect(next.phones).toHaveLength(3);
    expect(next.phones[2]).toEqual({ label: '', number: '' });
  });

  it('removes only the requested phone row', () => {
    const next = withRemovedPhone(formFromContact(CONTACT), 0);
    expect(next.phones).toEqual([{ label: 'Мобильный', number: '+7 900 765-43-21' }]);
  });

  it('rejects a blank full name', () => {
    const form = withField(formFromContact(CONTACT), 'fullName', '   ');
    expect(formValidationError(form)).toBe('Укажите ФИО');
  });

  it('accepts a draft with a full name', () => {
    expect(formValidationError(formFromContact(CONTACT))).toBeNull();
  });

  it('trims fields and drops fully empty phone rows on save', () => {
    const form = withField(formFromContact(CONTACT), 'fullName', '  Иванов   Иван ');
    const withEmptyRow = withAddedPhone(form);
    const result = formToContact(withEmptyRow);

    expect(result.fullName).toBe('Иванов Иван');
    expect(result.phones).toHaveLength(2);
  });

  it('keeps a phone row that has only a label', () => {
    const form = withAddedPhone(formFromContact(CONTACT));
    const labelOnly = withPhone(form, 2, 'label', 'Факс');
    expect(formToContact(labelOnly).phones).toHaveLength(3);
  });
});

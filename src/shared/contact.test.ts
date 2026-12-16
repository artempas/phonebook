import { describe, it, expect } from 'vitest';
import {
  cleanText,
  contactValidationError,
  sanitizeContact,
  type Contact,
} from './contact';

const CONTACT: Contact = {
  id: 'a',
  fullName: 'Иванов Иван',
  position: '',
  division: '',
  department: '',
  phones: [],
};

describe('cleanText', () => {
  it('collapses repeated spaces and trims the edges', () => {
    expect(cleanText('  Иванов   Иван ')).toBe('Иванов Иван');
  });

  it('returns an empty string for whitespace-only input', () => {
    expect(cleanText(' \t\n ')).toBe('');
  });
});

describe('sanitizeContact', () => {
  it('cleans every text field and every phone', () => {
    expect(
      sanitizeContact({
        ...CONTACT,
        fullName: ' Иванов  Иван ',
        position: ' Бухгалтер ',
        phones: [{ label: ' Внутренний ', number: ' 12-46 ' }],
      })
    ).toEqual({
      ...CONTACT,
      fullName: 'Иванов Иван',
      position: 'Бухгалтер',
      phones: [{ label: 'Внутренний', number: '12-46' }],
    });
  });

  it('drops phone rows that have neither a label nor a number', () => {
    expect(
      sanitizeContact({
        ...CONTACT,
        phones: [
          { label: '  ', number: '' },
          { label: 'Факс', number: '' },
          { label: '', number: '12-46' },
        ],
      }).phones
    ).toEqual([
      { label: 'Факс', number: '' },
      { label: '', number: '12-46' },
    ]);
  });
});

describe('contactValidationError', () => {
  it('requires a non-empty id', () => {
    expect(contactValidationError({ ...CONTACT, id: '' })).toBe('Некорректный контакт');
  });

  it('requires a full name', () => {
    expect(contactValidationError({ ...CONTACT, fullName: '   ' })).toBe('Укажите ФИО');
  });

  it('accepts a valid contact', () => {
    expect(contactValidationError(CONTACT)).toBeNull();
  });
});

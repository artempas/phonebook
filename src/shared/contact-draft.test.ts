import { describe, it, expect } from 'vitest';
import { normalizeContactDraft, validateContactDraft } from './contact-draft';

describe('normalizeContactDraft', () => {
  it('collapses whitespace in every text field', () => {
    expect(
      normalizeContactDraft({
        fullName: '  Иванов   Иван\tИванович ',
        position: ' Главный  бухгалтер ',
        division: ' Административная  дирекция ',
        department: ' Бухгалтерия ',
        phones: [],
      })
    ).toEqual({
      fullName: 'Иванов Иван Иванович',
      position: 'Главный бухгалтер',
      division: 'Административная дирекция',
      department: 'Бухгалтерия',
      phones: [],
    });
  });

  it('drops phone rows without a number and labels the ones without a label', () => {
    expect(
      normalizeContactDraft({
        fullName: 'Иванов',
        phones: [
          { label: 'Внутренний', number: ' 12-34 ' },
          { label: 'Мобильный', number: '   ' },
          { label: '', number: '(495) 840-24-27' },
        ],
      }).phones
    ).toEqual([
      { label: 'Внутренний', number: '12-34' },
      { label: 'Телефон', number: '(495) 840-24-27' },
    ]);
  });

  it('survives anything IPC might deliver instead of a draft', () => {
    const empty = {
      fullName: '',
      position: '',
      division: '',
      department: '',
      phones: [],
    };
    expect(normalizeContactDraft(null)).toEqual(empty);
    expect(normalizeContactDraft('Иванов')).toEqual(empty);
    expect(normalizeContactDraft({ fullName: 42, phones: 'нет' })).toEqual(empty);
    expect(normalizeContactDraft({ fullName: 'Иванов', phones: [null, 7] })).toEqual({
      ...empty,
      fullName: 'Иванов',
    });
  });
});

describe('validateContactDraft', () => {
  it('accepts a contact with just a name — телефон необязателен', () => {
    expect(validateContactDraft(normalizeContactDraft({ fullName: 'Иванов' }))).toBeNull();
  });

  it('rejects a name made of whitespace only', () => {
    // Именно на нормализованном черновике: до нормализации пробелы прошли бы
    // проверку на непустоту.
    expect(validateContactDraft(normalizeContactDraft({ fullName: '   ' }))).toBe(
      'Укажите Ф.И.О.'
    );
  });
});

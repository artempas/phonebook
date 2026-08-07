import { describe, it, expect } from 'vitest';
import { primaryPhone, metaSegments } from './contact-display';
import type { Contact } from '../../shared/contact';

const contact = (over: Partial<Contact>): Contact => ({
  id: '1',
  fullName: 'Иванов Иван',
  position: '',
  division: '',
  department: '',
  phones: [],
  ...over,
});

describe('primaryPhone', () => {
  it('prefers the phone labelled внутренний', () => {
    const c = contact({
      phones: [
        { label: 'Мобильный', number: '+7 900 000-00-00' },
        { label: 'Внутренний', number: '12-46' },
      ],
    });
    expect(primaryPhone(c)).toBe('12-46');
  });

  it('matches the label regardless of case and ё', () => {
    const c = contact({ phones: [{ label: 'ВНУТРЕННИЙ', number: '15-02' }] });
    expect(primaryPhone(c)).toBe('15-02');
  });

  it('falls back to the first phone when no internal one exists', () => {
    const c = contact({
      phones: [
        { label: 'Мобильный', number: '+7 900 111-22-33' },
        { label: 'Факс', number: '+7 495 000-00-00' },
      ],
    });
    expect(primaryPhone(c)).toBe('+7 900 111-22-33');
  });

  it('returns null when the contact has no phones', () => {
    expect(primaryPhone(contact({}))).toBeNull();
  });
});

describe('metaSegments', () => {
  it('returns position, division and department in order', () => {
    const c = contact({ position: 'Инженер', division: 'Дирекция', department: 'Отдел' });
    expect(metaSegments(c)).toEqual([
      { field: 'position', text: 'Инженер' },
      { field: 'division', text: 'Дирекция' },
      { field: 'department', text: 'Отдел' },
    ]);
  });

  it('drops empty fields so no dangling separator is rendered', () => {
    const c = contact({ position: 'Кладовщик', division: 'Административная дирекция' });
    expect(metaSegments(c)).toEqual([
      { field: 'position', text: 'Кладовщик' },
      { field: 'division', text: 'Административная дирекция' },
    ]);
  });

  it('returns an empty list when every field is empty', () => {
    expect(metaSegments(contact({}))).toEqual([]);
  });
});

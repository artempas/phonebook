import { describe, it, expect } from 'vitest';
import { normalizeText, tokenize, matchTier, search } from './search.service';
import type { Contact } from '../../shared/contact';

describe('normalizeText', () => {
  it('lowercases text', () => {
    expect(normalizeText('ИВАНОВ')).toBe('иванов');
  });

  it('replaces ё with е', () => {
    expect(normalizeText('Королёв')).toBe('королев');
  });

  it('replaces uppercase Ё with е', () => {
    expect(normalizeText('КОРОЛЁВ')).toBe('королев');
  });

  it('collapses repeated spaces', () => {
    expect(normalizeText('иванов    иван')).toBe('иванов иван');
  });

  it('trims leading and trailing spaces', () => {
    expect(normalizeText('  иванов  ')).toBe('иванов');
  });
});

describe('tokenize', () => {
  it('splits a multi-word query into tokens', () => {
    expect(tokenize('иванов бухг')).toEqual(['иванов', 'бухг']);
  });

  it('returns an empty array for an empty query', () => {
    expect(tokenize('')).toEqual([]);
  });

  it('returns an empty array for a whitespace-only query', () => {
    expect(tokenize('   ')).toEqual([]);
  });

  it('normalizes tokens', () => {
    expect(tokenize('  Королёв   ИВАНОВ  ')).toEqual(['королев', 'иванов']);
  });
});

describe('matchTier', () => {
  it('scores tier 3 for a word-start match', () => {
    const result = matchTier('иван', 'Иванов Иван');
    expect(result).toEqual({ tier: 3, start: 0, end: 4 });
  });

  it('scores tier 2 for a substring match not at word start', () => {
    const result = matchTier('ванов', 'Иванов Иван');
    expect(result).toEqual({ tier: 2, start: 1, end: 6 });
  });

  it('scores tier 1 for a letter skipped at the end of the word', () => {
    const result = matchTier('иванв', 'Иванов Иван');
    expect(result).toEqual({ tier: 1, start: 0, end: 6 });
  });

  it('scores tier 1 for a letter skipped in the middle of the word', () => {
    const result = matchTier('ивнов', 'Иванов Иван');
    expect(result).toEqual({ tier: 1, start: 0, end: 6 });
  });

  it('returns null when nothing matches', () => {
    expect(matchTier('петров', 'Иванов Иван')).toBeNull();
  });

  it('does not match a permutation (ивнаов) as a typo', () => {
    expect(matchTier('ивнаов', 'Иванов Иван')).toBeNull();
  });

  it('is case-insensitive and normalizes ё/е', () => {
    expect(matchTier('королев', 'Королёв Пётр')).toEqual({ tier: 3, start: 0, end: 7 });
  });

  it('prefers a word-start match over an earlier substring match', () => {
    // «диван» содержит «иван» внутри слова, «Иванов» начинается с него — побеждает второе.
    const result = matchTier('иван', 'Диван Иванов');
    expect(result).toEqual({ tier: 3, start: 6, end: 10 });
  });

  it('returns correct indices that slice the raw field value', () => {
    // Regression test: fieldNormalize preserves string length so indices stay valid
    // for the original fieldValue (needed for UI highlighting).
    const fieldValue = '  Иванов  Петр  ';
    const result = matchTier('иван', fieldValue);
    expect(result).not.toBeNull();
    if (result) {
      const sliced = fieldValue.slice(result.start, result.end);
      expect(sliced).toBe('Иван');
    }
  });
});

const CONTACTS: Contact[] = [
  {
    id: '1',
    fullName: 'Иванов Иван',
    position: 'Бухгалтер',
    division: 'Административная дирекция',
    department: 'Бухгалтерия',
    phones: [],
  },
  {
    id: '2',
    fullName: 'Иванова Мария',
    position: 'Менеджер',
    division: 'Дирекция по продажам',
    department: 'Отдел продаж',
    phones: [],
  },
  {
    id: '3',
    fullName: 'Королёв Пётр',
    position: 'Инженер',
    division: 'Дирекция по разработке',
    department: 'Отдел бэкенда',
    phones: [],
  },
  {
    id: '4',
    fullName: 'Сидоров Алексей',
    position: 'Руководитель отдела',
    division: 'Дирекция по разработке',
    department: 'Иванов', // department назван в честь однофамильца — проверяет вес полей
    phones: [],
  },
];

describe('search — order table', () => {
  it('ranks an exact full-name word-start match above a department-name coincidence', () => {
    const results = search(CONTACTS, 'иванов');
    expect(results[0].contact.id).toBe('1');
  });

  it('finds a contact by surname via ё/е normalization', () => {
    const results = search(CONTACTS, 'королев');
    expect(results.map((r) => r.contact.id)).toEqual(['3']);
  });

  it('matches a multi-token query across different fields (AND semantics)', () => {
    const results = search(CONTACTS, 'иванов бухг');
    expect(results.map((r) => r.contact.id)).toEqual(['1']);
  });

  it('excludes a contact when one token matches no field', () => {
    const results = search(CONTACTS, 'иванов космонавт');
    expect(results).toEqual([]);
  });

  it('weighs fullName above position/division/department', () => {
    // 'иванова' matches contact 2 fullName at tier 3 (weight fullName),
    // while contact 4 only matches via department 'Иванов' at a lower field weight.
    const results = search(CONTACTS, 'иванов');
    const ids = results.map((r) => r.contact.id);
    expect(ids.indexOf('1')).toBeLessThan(ids.indexOf('4'));
  });

  it('returns the whole book sorted by fullName on an empty query', () => {
    const results = search(CONTACTS, '');
    expect(results.map((r) => r.contact.fullName)).toEqual([
      'Иванов Иван',
      'Иванова Мария',
      'Королёв Пётр',
      'Сидоров Алексей',
    ]);
    expect(results.every((r) => r.score === 0)).toBe(true);
  });

  it('returns an empty array for a query with no matches', () => {
    expect(search(CONTACTS, 'несуществующий')).toEqual([]);
  });

  it('exposes match positions for highlighting', () => {
    const results = search(CONTACTS, 'иван');
    const top = results[0];
    expect(top.matches).toEqual([{ field: 'fullName', start: 0, end: 4 }]);
  });

  it('merges overlapping ranges when two tokens match the same field', () => {
    const results = search(CONTACTS, 'иванов иван');
    const top = results[0];
    // Both tokens match the first word 'Иванов', should merge to single range
    expect(top.matches).toEqual([{ field: 'fullName', start: 0, end: 6 }]);
  });

  it('keeps separate ranges when tokens match different fields', () => {
    const results = search(CONTACTS, 'иванов бухг');
    const top = results[0];
    // 'иванов' matches fullName, 'бухг' matches position—should have two entries
    expect(top.matches).toHaveLength(2);
    expect(top.matches.some((m) => m.field === 'fullName')).toBe(true);
    expect(top.matches.some((m) => m.field === 'position')).toBe(true);
  });
});

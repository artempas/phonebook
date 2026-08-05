import { describe, it, expect } from 'vitest';
import { normalizeText, tokenize, matchTier } from './search.service';

describe('normalizeText', () => {
  it('lowercases text', () => {
    expect(normalizeText('ИВАНОВ')).toBe('иванов');
  });

  it('replaces ё with е', () => {
    expect(normalizeText('Королёв')).toBe('королев');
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

import { describe, it, expect } from 'vitest';
import { normalizeText, tokenize } from './search.service';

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

import { describe, it, expect } from 'vitest';
import { nextFocusIndex, retainFocusIndex } from './focus-navigation';
import type { RankedContact } from '../search/search.service';

const ranked = (ids: string[]): RankedContact[] =>
  ids.map((id) => ({
    contact: { id, fullName: id, position: '', division: '', department: '', phones: [] },
    score: 0,
    matches: [],
  }));

describe('nextFocusIndex', () => {
  it('moves down within bounds', () => {
    expect(nextFocusIndex(0, 1, 5)).toBe(1);
  });

  it('moves up within bounds', () => {
    expect(nextFocusIndex(3, -1, 5)).toBe(2);
  });

  it('stops at the last item instead of wrapping', () => {
    expect(nextFocusIndex(4, 1, 5)).toBe(4);
  });

  it('stops at the first item instead of wrapping', () => {
    expect(nextFocusIndex(0, -1, 5)).toBe(0);
  });

  it('returns -1 for an empty list', () => {
    expect(nextFocusIndex(0, 1, 0)).toBe(-1);
  });
});

describe('retainFocusIndex', () => {
  it('keeps focus on the same contact id after results change', () => {
    expect(retainFocusIndex('b', ranked(['a', 'b', 'c']))).toBe(1);
  });

  it('falls back to the first result when the id is gone', () => {
    expect(retainFocusIndex('z', ranked(['a', 'b']))).toBe(0);
  });

  it('falls back to the first result when no previous id is known', () => {
    expect(retainFocusIndex(null, ranked(['a', 'b']))).toBe(0);
  });

  it('returns -1 when there are no results', () => {
    expect(retainFocusIndex('a', [])).toBe(-1);
  });
});

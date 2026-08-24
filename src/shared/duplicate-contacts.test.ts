import { describe, it, expect } from 'vitest';
import { findManualDuplicates } from './duplicate-contacts';
import type { Contact } from './contact';

function contact(id: string, fullName: string): Contact {
  return { id, fullName, position: '', division: '', department: '', phones: [] };
}

describe('findManualDuplicates', () => {
  it('pairs a manual contact with the imported one sharing its name', () => {
    const manual = [contact('m1', 'Петров Пётр')];
    const imported = [contact('i1', 'Иванов Иван'), contact('i2', 'Петров Пётр')];
    expect(findManualDuplicates(imported, manual)).toEqual([
      { imported: imported[1], manual: manual[0] },
    ]);
  });

  it('matches case- and ё-insensitively, same as search', () => {
    const manual = [contact('m1', 'петров пётр')];
    const imported = [contact('i1', 'ПЕТРОВ ПЕТР')];
    expect(findManualDuplicates(imported, manual)).toEqual([
      { imported: imported[0], manual: manual[0] },
    ]);
  });

  it('returns nothing when no name overlaps', () => {
    expect(findManualDuplicates([contact('i1', 'Иванов')], [contact('m1', 'Петров')])).toEqual([]);
  });

  it('returns nothing for an empty manual list', () => {
    expect(findManualDuplicates([contact('i1', 'Иванов')], [])).toEqual([]);
  });

  it('skips a manual contact with a blank name instead of matching every blank import row', () => {
    const manual = [contact('m1', '   ')];
    const imported = [contact('i1', '')];
    expect(findManualDuplicates(imported, manual)).toEqual([]);
  });

  it('pairs each manual contact with a match, one pair per manual contact', () => {
    const manual = [contact('m1', 'Иванов Иван'), contact('m2', 'Петров Пётр')];
    const imported = [contact('i1', 'Петров Пётр'), contact('i2', 'Иванов Иван')];
    expect(findManualDuplicates(imported, manual)).toEqual([
      { imported: imported[1], manual: manual[0] },
      { imported: imported[0], manual: manual[1] },
    ]);
  });
});

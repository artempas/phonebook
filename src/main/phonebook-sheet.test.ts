import { describe, it, expect } from 'vitest';
import { parseContacts } from './phonebook-sheet';
import type { CellValue } from './testing/xlsx-fixture';
import type { Worksheet } from './xlsx-workbook';
import { buildXlsx } from './testing/xlsx-fixture';
import { readWorkbook } from './xlsx-workbook';

function sheetOf(rows: CellValue[][], merges: string[] = []): Worksheet {
  return readWorkbook(buildXlsx([{ name: 'справочник', rows, merges }]))[0];
}

/** Шапка образца: двухэтажная, с «Телефонный номер» над парой столбцов. */
const HEADER: CellValue[][] = [
  ['Телефонный справочник'],
  ['Должность', 'Ф.И.О', 'индекс', 'Телефонный номер', null],
  [null, null, null, null, 'Внутренний'],
];
const HEADER_MERGES = ['A1:E1', 'A2:A3', 'B2:B3', 'C2:C3', 'D2:E2'];

function parse(dataRows: CellValue[][], extraMerges: string[] = []) {
  const rows = [...HEADER, ...dataRows];
  return parseContacts(sheetOf(rows, [...HEADER_MERGES, ...extraMerges]));
}

describe('parseContacts', () => {
  it('reads a contact row into every field', () => {
    const contacts = parse([
      ['Руководство'],
      ['Генеральный директор', 'Орлова Александра Николаевна', '499', '840-24-27', '6-28'],
    ]);
    expect(contacts).toHaveLength(1);
    expect(contacts![0]).toMatchObject({
      fullName: 'Орлова Александра Николаевна',
      position: 'Генеральный директор',
      division: 'Руководство',
      department: '',
      phones: [
        { label: 'Городской', number: '(499) 840-24-27' },
        { label: 'Внутренний', number: '6-28' },
      ],
    });
  });

  it('labels the phone columns from the two-storey header', () => {
    const contacts = parse([['Специалист', 'Иванов Иван', '495', '111-22-33', '1-11']]);
    expect(contacts![0].phones.map((phone) => phone.label)).toEqual(['Городской', 'Внутренний']);
  });

  it('keeps numbers as written in the source', () => {
    const contacts = parse([['Специалист', 'Иванов Иван', '495', '677-11-41, 7-92#', '3-71']]);
    expect(contacts![0].phones[0].number).toBe('(495) 677-11-41, 7-92#');
  });

  it('omits the area code when the column is empty', () => {
    const contacts = parse([['Специалист', 'Иванов Иван', null, '677-11-41', '3-71']]);
    expect(contacts![0].phones[0].number).toBe('677-11-41');
  });

  it('drops phones whose cell is empty rather than adding blank entries', () => {
    const contacts = parse([['Специалист', 'Иванов Иван', '495', null, '3-71']]);
    expect(contacts![0].phones).toEqual([{ label: 'Внутренний', number: '3-71' }]);
  });

  it('treats a heading with an org unit code as a division and resets the department', () => {
    const contacts = parse([
      ['Управление делами (АБВН)'],
      ['Начальник управления', 'Григорьева Мария Романовна', '499', '747-53-45', '8-60'],
      ['Организационный отдел'],
      ['Ведущий специалист', 'Жуков Евгений Станиславович', '495', '458-29-15', '3-49'],
      ['Управление качества (АБВСМК)'],
      ['Начальник управления', 'Петров Пётр Петрович', '495', '100-00-00', '1-00'],
    ]);
    expect(
      contacts!.map((contact) => [contact.division, contact.department])
    ).toEqual([
      ['Управление делами (АБВН)', ''],
      ['Управление делами (АБВН)', 'Организационный отдел'],
      ['Управление качества (АБВСМК)', ''],
    ]);
  });

  it('recognises a subunit by its leading or trailing word when there is no code', () => {
    const contacts = parse([
      ['Руководство'],
      ['Ситуационный центр'],
      ['Диспетчер', 'Попов Сергей Иванович', '496', '682-91-23', '1-69'],
      ['Отдел контроля'],
      ['Специалист', 'Левин Артём Денисович', '495', '396-35-62', '7-59'],
      ['Экспертно-аналитический отдел'],
      ['Эксперт', 'Рябова Юлия Павловна', '499', '484-17-87', '2-20'],
    ]);
    expect(contacts!.map((contact) => contact.department)).toEqual([
      'Ситуационный центр',
      'Отдел контроля',
      'Экспертно-аналитический отдел',
    ]);
    expect(new Set(contacts!.map((contact) => contact.division))).toEqual(new Set(['Руководство']));
  });

  it('collapses the stray whitespace headings carry in real workbooks', () => {
    const contacts = parse([
      [' Управление  делами  (АБВН) '],
      ['Начальник управления  ', 'Григорьева   Мария Романовна', '499', '747-53-45', '8-60'],
    ]);
    expect(contacts![0].division).toBe('Управление делами (АБВН)');
    expect(contacts![0].position).toBe('Начальник управления');
    expect(contacts![0].fullName).toBe('Григорьева Мария Романовна');
  });

  it('ignores rows that carry phones but no name', () => {
    const contacts = parse([
      ['Руководство'],
      ['Диспетчер', null, null, '590-54-79', '6-68'],
      ['Специалист', 'Иванов Иван', '495', '111-22-33', '1-11'],
    ]);
    expect(contacts!.map((contact) => contact.fullName)).toEqual(['Иванов Иван']);
  });

  it('ignores a name cell that holds a number instead of a name', () => {
    const contacts = parse([
      ['Руководство'],
      ['Сменный диспетчер', 15, null, '918-73-98', '1-16'],
      ['Специалист', 'Иванов Иван', '495', '111-22-33', '1-11'],
    ]);
    expect(contacts!.map((contact) => contact.fullName)).toEqual(['Иванов Иван']);
  });

  it('ignores values left inside merged cells that are not the top-left one', () => {
    // A2:A3 объединены, но в A3 остался мусор от прошлых правок — на экране его
    // нет, и в разбор он попадать не должен.
    const rows: CellValue[][] = [
      ['Телефонный справочник'],
      ['Должность', 'Ф.И.О', 'индекс', 'Телефонный номер', null],
      [5, null, null, null, 'Внутренний'],
      ['Руководство'],
      ['Специалист', 'Иванов Иван', '495', '111-22-33', '1-11'],
    ];
    const contacts = parseContacts(sheetOf(rows, HEADER_MERGES));
    expect(contacts!.map((contact) => contact.division)).toEqual(['Руководство']);
  });

  it('gives the same ids to the same file on a repeated import', () => {
    const rows: CellValue[][] = [
      ['Руководство'],
      ['Специалист', 'Иванов Иван', '495', '111-22-33', '1-11'],
      ['Специалист', 'Петров Пётр', '495', '111-22-34', '1-12'],
    ];
    expect(parse(rows)!.map((contact) => contact.id)).toEqual(
      parse(rows)!.map((contact) => contact.id)
    );
  });

  it('keeps ids stable when rows shift within the sheet', () => {
    const ivanov: CellValue[] = ['Специалист', 'Иванов Иван', '495', '111-22-33', '1-11'];
    const petrov: CellValue[] = ['Специалист', 'Петров Пётр', '495', '111-22-34', '1-12'];
    const before = parse([['Руководство'], ivanov])![0].id;
    const after = parse([['Руководство'], petrov, ivanov])![1].id;
    expect(after).toBe(before);
  });

  it('separates full duplicates so ids stay unique', () => {
    const row: CellValue[] = ['Специалист', 'Иванов Иван', '495', '111-22-33', '1-11'];
    const contacts = parse([['Руководство'], row, row]);
    expect(contacts![0].id).not.toBe(contacts![1].id);
  });

  it('returns null when the sheet has no full name column', () => {
    expect(
      parseContacts(
        sheetOf([
          ['Товар', 'Цена'],
          ['Гайка', '10'],
        ])
      )
    ).toBeNull();
  });

  it('returns an empty list for a sheet that has a header and nothing else', () => {
    expect(parse([])).toEqual([]);
  });

  it('reads a single-storey header without an area code column', () => {
    const contacts = parseContacts(
      sheetOf([
        ['ФИО', 'Должность', 'Мобильный'],
        ['Иванов Иван', 'Специалист', '+7 900 765-43-21'],
      ])
    );
    expect(contacts![0]).toMatchObject({
      fullName: 'Иванов Иван',
      position: 'Специалист',
      phones: [{ label: 'Мобильный', number: '+7 900 765-43-21' }],
    });
  });
});

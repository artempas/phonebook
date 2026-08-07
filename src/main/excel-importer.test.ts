import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { importContacts, ImportError } from './excel-importer';
import { buildXlsx, type CellValue } from './testing/xlsx-fixture';

describe('importContacts', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'phonebook-import-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function writeWorkbook(content: Buffer, name = 'contacts.xlsx'): string {
    const path = join(dir, name);
    writeFileSync(path, content);
    return path;
  }

  const HEADER: CellValue[][] = [
    ['Телефонный справочник'],
    ['Должность', 'Ф.И.О', 'индекс', 'Телефонный номер', null],
    [null, null, null, null, 'Внутренний'],
  ];
  const HEADER_MERGES = ['A1:E1', 'A2:A3', 'B2:B3', 'C2:C3', 'D2:E2'];

  function phonebook(dataRows: CellValue[][]): Buffer {
    return buildXlsx([
      { name: 'справочник', rows: [...HEADER, ...dataRows], merges: HEADER_MERGES },
    ]);
  }

  it('rejects with ImportError when the file does not exist', async () => {
    await expect(importContacts(join(dir, 'missing.xlsx'))).rejects.toBeInstanceOf(ImportError);
  });

  it('rejects with ImportError when the extension is not .xlsx', async () => {
    const csvPath = join(dir, 'contacts.csv');
    writeFileSync(csvPath, '', 'utf-8');
    await expect(importContacts(csvPath)).rejects.toBeInstanceOf(ImportError);
  });

  it('reports a file that is not a workbook instead of crashing', async () => {
    const path = writeWorkbook(Buffer.from('это не книга Excel'));
    await expect(importContacts(path)).rejects.toThrow(/не похож на книгу Excel/);
  });

  it('parses contacts out of a real workbook', async () => {
    const path = writeWorkbook(
      phonebook([
        ['Руководство'],
        ['Генеральный директор', 'Орлова Александра Николаевна', '499', '840-24-27', '6-28'],
        ['Управление делами (АБВН)'],
        ['Начальник управления', 'Григорьева Мария Романовна', '499', '747-53-45', '8-60'],
        ['Организационный отдел'],
        ['Ведущий специалист', 'Жуков Евгений Станиславович', '495', '458-29-15', '3-49'],
      ])
    );

    const contacts = await importContacts(path);
    expect(contacts).toHaveLength(3);
    expect(contacts[2]).toMatchObject({
      fullName: 'Жуков Евгений Станиславович',
      position: 'Ведущий специалист',
      division: 'Управление делами (АБВН)',
      department: 'Организационный отдел',
      phones: [
        { label: 'Городской', number: '(495) 458-29-15' },
        { label: 'Внутренний', number: '3-49' },
      ],
    });
  });

  it('produces stable ids across repeated imports of the same file', async () => {
    const path = writeWorkbook(
      phonebook([
        ['Руководство'],
        ['Специалист', 'Иванов Иван', '495', '111-22-33', '1-11'],
        ['Специалист', 'Петров Пётр', '495', '111-22-34', '1-12'],
      ])
    );
    const first = await importContacts(path);
    const second = await importContacts(path);
    expect(first.map((contact) => contact.id)).toEqual(second.map((contact) => contact.id));
  });

  it('finds the phonebook when it is not the first sheet', async () => {
    const path = writeWorkbook(
      buildXlsx([
        { name: 'Инструкция', rows: [['Как пользоваться справочником']] },
        {
          name: 'справочник',
          rows: [...HEADER, ['Руководство'], ['Специалист', 'Иванов Иван', '495', '1-2-3', '1-11']],
          merges: HEADER_MERGES,
        },
      ])
    );
    const contacts = await importContacts(path);
    expect(contacts.map((contact) => contact.fullName)).toEqual(['Иванов Иван']);
  });

  it('reports a workbook without a phonebook sheet', async () => {
    const path = writeWorkbook(
      buildXlsx([
        {
          name: 'Прайс',
          rows: [
            ['Товар', 'Цена'],
            ['Гайка', '10'],
          ],
        },
      ])
    );
    await expect(importContacts(path)).rejects.toThrow(/Ф\.И\.О/);
  });

  it('returns an empty list for a phonebook sheet without data rows', async () => {
    // Пустой результат — не ошибка импортёра: сообщение про «ни одного
    // контакта» принадлежит AppContext, и подменять его жалобой на шапку нельзя.
    const path = writeWorkbook(phonebook([]));
    await expect(importContacts(path)).resolves.toEqual([]);
  });
});

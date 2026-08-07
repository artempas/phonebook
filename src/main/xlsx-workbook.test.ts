import { describe, it, expect } from 'vitest';
import { columnIndexOf, readWorkbook, XlsxError } from './xlsx-workbook';
import { buildXlsx, buildZip } from './testing/xlsx-fixture';

describe('columnIndexOf', () => {
  it('maps column letters to zero-based indices', () => {
    expect(columnIndexOf('A1')).toBe(0);
    expect(columnIndexOf('E7')).toBe(4);
    expect(columnIndexOf('Z')).toBe(25);
    expect(columnIndexOf('AA')).toBe(26);
    expect(columnIndexOf('AB10')).toBe(27);
  });
});

describe('readWorkbook', () => {
  it('reads shared strings and numbers as text', () => {
    const [sheet] = readWorkbook(
      buildXlsx([{ name: 'Лист1', rows: [['Иванов', 42], ['один']] }])
    );
    expect(sheet.name).toBe('Лист1');
    expect(sheet.rows[0]).toEqual(['Иванов', '42']);
    expect(sheet.rows[1]).toEqual(['один']);
  });

  it('fills gaps left by skipped cells and rows', () => {
    const [sheet] = readWorkbook(
      buildXlsx([{ name: 'S', rows: [['a', null, 'c'], [], ['x']] }])
    );
    expect(sheet.rows[0]).toEqual(['a', '', 'c']);
    expect(sheet.rows[1]).toEqual([]);
    expect(sheet.rows[2]).toEqual(['x']);
    // Дыр быть не должно: перебор массива обязан видеть каждую ячейку.
    expect(sheet.rows[0].map((cell) => cell.length)).toEqual([1, 0, 1]);
  });

  it('returns merged ranges with zero-based inclusive bounds', () => {
    const [sheet] = readWorkbook(
      buildXlsx([{ name: 'S', rows: [['шапка']], merges: ['A1:C1', 'B2:B4'] }])
    );
    expect(sheet.merges).toEqual([
      { firstRow: 0, lastRow: 0, firstColumn: 0, lastColumn: 2 },
      { firstRow: 1, lastRow: 3, firstColumn: 1, lastColumn: 1 },
    ]);
  });

  it('decodes XML entities in cell text', () => {
    const [sheet] = readWorkbook(buildXlsx([{ name: 'S', rows: [['АО "АБВ" & Ко <1>']] }]));
    expect(sheet.rows[0][0]).toBe('АО "АБВ" & Ко <1>');
  });

  it('keeps sheets in workbook order and skips hidden ones', () => {
    const workbook = readWorkbook(
      buildXlsx([
        { name: 'Первый', rows: [['a']] },
        { name: 'Черновик', rows: [['b']], hidden: true },
        { name: 'Второй', rows: [['c']] },
      ])
    );
    expect(workbook.map((sheet) => sheet.name)).toEqual(['Первый', 'Второй']);
  });

  it('reads inline strings', () => {
    const workbook = readWorkbook(
      buildZip([
        {
          name: '_rels/.rels',
          data:
            '<Relationships><Relationship Id="rId1" Type="http://x/officeDocument"' +
            ' Target="xl/workbook.xml"/></Relationships>',
        },
        {
          name: 'xl/workbook.xml',
          data: '<workbook><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>',
        },
        {
          name: 'xl/_rels/workbook.xml.rels',
          data:
            '<Relationships><Relationship Id="rId1" Type="http://x/worksheet"' +
            ' Target="worksheets/sheet1.xml"/></Relationships>',
        },
        {
          name: 'xl/worksheets/sheet1.xml',
          data:
            '<worksheet><sheetData><row r="1">' +
            '<c r="A1" t="inlineStr"><is><t>Иванов</t></is></c>' +
            '<c r="B1" t="inlineStr"><is><r><t>Иван</t></r><r><t> Иванович</t></r></is></c>' +
            '</row></sheetData></worksheet>',
        },
      ])
    );
    expect(workbook[0].rows[0]).toEqual(['Иванов', 'Иван Иванович']);
  });

  it('rejects a workbook without any sheet part', () => {
    expect(() =>
      readWorkbook(
        buildZip([
          {
            name: 'xl/workbook.xml',
            data: '<workbook><sheets></sheets></workbook>',
          },
        ])
      )
    ).toThrow(XlsxError);
  });

  it('rejects an archive that is not a workbook at all', () => {
    expect(() => readWorkbook(buildZip([{ name: 'readme.txt', data: 'hello' }]))).toThrow(
      XlsxError
    );
  });
});

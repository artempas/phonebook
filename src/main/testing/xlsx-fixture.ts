import { deflateRawSync } from 'zlib';

/**
 * Сборка .xlsx для тестов. Держать в репозитории двоичный образец книги было бы
 * непрозрачно: содержимое такого файла не видно в диффе, и понять, что именно
 * проверяет тест, можно только открыв его в Excel.
 */

export interface ZipEntry {
  name: string;
  data: string | Buffer;
  /** Без сжатия: нужно, чтобы проверить обе ветки распаковки. */
  stored?: boolean;
}

export type CellValue = string | number | null;

export interface SheetFixture {
  name: string;
  rows: CellValue[][];
  /** Диапазоны в нотации Excel, например 'A2:A3'. */
  merges?: string[];
  hidden?: boolean;
}

export function buildZip(entries: ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf-8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf-8');
    const stored = entry.stored === true;
    const payload = stored ? data : deflateRawSync(data);
    const checksum = crc32(data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(stored ? 0 : 8, 8);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(name.length, 26);
    locals.push(localHeader, name, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(stored ? 0 : 8, 10);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(name.length, 28);
    centralHeader.writeUInt32LE(offset, 42);
    centrals.push(centralHeader, name);

    offset += localHeader.length + name.length + payload.length;
  }

  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, directory, end]);
}

export function buildXlsx(sheets: SheetFixture[]): Buffer {
  const sharedStrings: string[] = [];
  const indexOfString = new Map<string, number>();
  const sheetParts = sheets.map((sheet, index) => ({
    sheet,
    partName: `worksheets/sheet${index + 1}.xml`,
    relationshipId: `rId${index + 1}`,
    xml: renderSheet(sheet, (text) => internString(text, sharedStrings, indexOfString)),
  }));

  const sharedStringsId = `rId${sheets.length + 1}`;

  const workbook =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"` +
    ` xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` +
    sheetParts
      .map(
        ({ sheet, relationshipId }, index) =>
          `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}"` +
          `${sheet.hidden ? ' state="hidden"' : ''} r:id="${relationshipId}"/>`
      )
      .join('') +
    `</sheets></workbook>`;

  const workbookRelationships =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    sheetParts
      .map(
        ({ partName, relationshipId }) =>
          `<Relationship Id="${relationshipId}" Type="http://schemas.openxmlformats.org/` +
          `officeDocument/2006/relationships/worksheet" Target="${partName}"/>`
      )
      .join('') +
    `<Relationship Id="${sharedStringsId}" Type="http://schemas.openxmlformats.org/` +
    `officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>` +
    `</Relationships>`;

  const rootRelationships =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/` +
    `relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

  const sharedStringsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"` +
    ` count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">` +
    sharedStrings.map((text) => `<si><t>${escapeXml(text)}</t></si>`).join('') +
    `</sst>`;

  return buildZip([
    { name: '[Content_Types].xml', data: contentTypes(sheetParts.map((part) => part.partName)) },
    // Корневые связи Excel кладёт без сжатия — заодно проверяется и эта ветка.
    { name: '_rels/.rels', data: rootRelationships, stored: true },
    { name: 'xl/workbook.xml', data: workbook },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRelationships },
    { name: 'xl/sharedStrings.xml', data: sharedStringsXml },
    ...sheetParts.map((part) => ({ name: `xl/${part.partName}`, data: part.xml })),
  ]);
}

function renderSheet(sheet: SheetFixture, intern: (text: string) => number): string {
  const rows = sheet.rows
    .map((cells, rowIndex) => {
      const rendered = cells
        .map((value, columnIndex) => {
          if (value === null || value === '') {
            return '';
          }
          const reference = `${columnName(columnIndex)}${rowIndex + 1}`;
          if (typeof value === 'number') {
            return `<c r="${reference}"><v>${value}</v></c>`;
          }
          return `<c r="${reference}" t="s"><v>${intern(value)}</v></c>`;
        })
        .join('');
      return `<row r="${rowIndex + 1}">${rendered}</row>`;
    })
    .join('');

  const merges = sheet.merges?.length
    ? `<mergeCells count="${sheet.merges.length}">` +
      sheet.merges.map((range) => `<mergeCell ref="${range}"/>`).join('') +
      `</mergeCells>`
    : '';

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetData>${rows}</sheetData>${merges}</worksheet>`
  );
}

function contentTypes(sheetParts: string[]): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-` +
    `officedocument.spreadsheetml.sheet.main+xml"/>` +
    sheetParts
      .map(
        (part) =>
          `<Override PartName="/xl/${part}" ContentType="application/vnd.openxmlformats-` +
          `officedocument.spreadsheetml.worksheet+xml"/>`
      )
      .join('') +
    `</Types>`
  );
}

function internString(
  text: string,
  sharedStrings: string[],
  indexOfString: Map<string, number>
): number {
  const known = indexOfString.get(text);
  if (known !== undefined) {
    return known;
  }
  const index = sharedStrings.push(text) - 1;
  indexOfString.set(text, index);
  return index;
}

export function columnName(index: number): string {
  let name = '';
  let remaining = index;
  do {
    name = String.fromCharCode(65 + (remaining % 26)) + name;
    remaining = Math.floor(remaining / 26) - 1;
  } while (remaining >= 0);
  return name;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index++) {
    let value = index;
    for (let bit = 0; bit < 8; bit++) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

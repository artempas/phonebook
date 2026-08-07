import { ZipArchive } from './zip-archive';

export class XlsxError extends Error {}

/** Прямоугольник объединённых ячеек, границы включительно, индексы с нуля. */
export interface CellRange {
  firstRow: number;
  lastRow: number;
  firstColumn: number;
  lastColumn: number;
}

export interface Worksheet {
  name: string;
  /** Плотная сетка значений: rows[строка][столбец], пустая ячейка — ''. */
  rows: string[][];
  merges: CellRange[];
}

const OFFICE_DOCUMENT_RELATIONSHIP = 'officeDocument';
const SHARED_STRINGS_RELATIONSHIP = 'sharedStrings';
const DEFAULT_WORKBOOK_PART = 'xl/workbook.xml';

/**
 * Читает листы книги .xlsx в виде сетки строк.
 *
 * Значения возвращаются так, как лежат в файле: числа — их текстовой записью
 * без применения числового формата. Для телефонного справочника этого
 * достаточно, а полноценная поддержка форматов (в том числе дат как порядковых
 * номеров) потребовала бы разбора styles.xml и здесь не нужна.
 */
export function readWorkbook(content: Buffer): Worksheet[] {
  const archive = new ZipArchive(content);

  const workbookPart = findWorkbookPart(archive);
  const workbookXml = archive.readText(workbookPart);
  if (workbookXml === null) {
    throw new XlsxError('В книге не найдена основная часть workbook.xml');
  }

  const workbookDirectory = directoryOf(workbookPart);
  const relationships = readRelationships(archive, workbookPart);
  const sharedStrings = readSharedStrings(archive, workbookDirectory, relationships);

  const worksheets: Worksheet[] = [];
  for (const sheet of parseSheetList(workbookXml)) {
    const target = sheet.relationshipId ? relationships.get(sheet.relationshipId) : undefined;
    if (!target) {
      continue;
    }
    const sheetXml = archive.readText(resolvePartPath(workbookDirectory, target));
    if (sheetXml === null) {
      continue;
    }
    worksheets.push(parseWorksheet(sheet.name, sheetXml, sharedStrings));
  }

  if (worksheets.length === 0) {
    throw new XlsxError('В книге не найдено ни одного листа');
  }
  return worksheets;
}

/**
 * Путь к workbook.xml берётся из корневых связей, а не подставляется
 * константой: часть книг (в том числе сохранённых сторонними генераторами)
 * кладёт её не в xl/.
 */
function findWorkbookPart(archive: ZipArchive): string {
  const rootRelationships = archive.readText('_rels/.rels');
  if (rootRelationships !== null) {
    for (const relationship of parseRelationshipElements(rootRelationships)) {
      if (relationship.type.endsWith(OFFICE_DOCUMENT_RELATIONSHIP)) {
        return resolvePartPath('', relationship.target);
      }
    }
  }
  return DEFAULT_WORKBOOK_PART;
}

interface Relationship {
  id: string;
  type: string;
  target: string;
}

function parseRelationshipElements(xml: string): Relationship[] {
  const relationships: Relationship[] = [];
  for (const match of xml.matchAll(/<Relationship\b([^>]*)>/g)) {
    const attributes = match[1];
    const id = attributeValue(attributes, 'Id');
    const type = attributeValue(attributes, 'Type');
    const target = attributeValue(attributes, 'Target');
    if (id && type && target) {
      relationships.push({ id, type, target });
    }
  }
  return relationships;
}

function readRelationships(archive: ZipArchive, part: string): Map<string, string> {
  const directory = directoryOf(part);
  const fileName = part.slice(directory.length ? directory.length + 1 : 0);
  const relationshipPart = joinPath(directory, `_rels/${fileName}.rels`);
  const xml = archive.readText(relationshipPart);
  const byId = new Map<string, string>();
  if (xml === null) {
    return byId;
  }
  for (const relationship of parseRelationshipElements(xml)) {
    byId.set(relationship.id, relationship.target);
  }
  return byId;
}

function readSharedStrings(
  archive: ZipArchive,
  workbookDirectory: string,
  relationships: Map<string, string>
): string[] {
  const xml = archive.readText(findSharedStringsPart(workbookDirectory, relationships));
  if (xml === null) {
    // Книга без общей таблицы строк допустима: все значения будут встроенными.
    return [];
  }
  const items: string[] = [];
  for (const match of xml.matchAll(/<si\b[^>]*(?:\/>|>([\s\S]*?)<\/si>)/g)) {
    items.push(match[1] === undefined ? '' : extractText(match[1]));
  }
  return items;
}

function findSharedStringsPart(
  workbookDirectory: string,
  relationships: Map<string, string>
): string {
  for (const target of relationships.values()) {
    if (target.endsWith('sharedStrings.xml')) {
      return resolvePartPath(workbookDirectory, target);
    }
  }
  return joinPath(workbookDirectory, `${SHARED_STRINGS_RELATIONSHIP}.xml`);
}

interface SheetReference {
  name: string;
  relationshipId: string | null;
}

function parseSheetList(workbookXml: string): SheetReference[] {
  const sheets: SheetReference[] = [];
  const container = workbookXml.match(/<sheets\b[^>]*>([\s\S]*?)<\/sheets>/);
  if (!container) {
    return sheets;
  }
  for (const match of container[1].matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const attributes = match[1];
    const state = attributeValue(attributes, 'state');
    // Скрытые листы в справочнике не показывают — обычно это черновики или
    // служебные таблицы, и подхватить их вместо настоящего листа было бы хуже,
    // чем не найти ничего.
    if (state === 'hidden' || state === 'veryHidden') {
      continue;
    }
    sheets.push({
      name: attributeValue(attributes, 'name') ?? '',
      relationshipId: attributeValue(attributes, 'r:id'),
    });
  }
  return sheets;
}

function parseWorksheet(name: string, xml: string, sharedStrings: string[]): Worksheet {
  const rows: string[][] = [];
  const sheetData = xml.match(/<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/);

  if (sheetData) {
    let nextRowIndex = 0;
    for (const rowMatch of sheetData[1].matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const declaredRow = attributeValue(rowMatch[1], 'r');
      const rowIndex = declaredRow ? Number(declaredRow) - 1 : nextRowIndex;
      nextRowIndex = rowIndex + 1;

      const cells: string[] = [];
      let nextColumnIndex = 0;
      for (const cellMatch of (rowMatch[2] ?? '').matchAll(
        /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
      )) {
        const reference = attributeValue(cellMatch[1], 'r');
        const columnIndex = reference ? columnIndexOf(reference) : nextColumnIndex;
        nextColumnIndex = columnIndex + 1;
        cells[columnIndex] = readCellValue(cellMatch[1], cellMatch[2] ?? '', sharedStrings);
      }
      rows[rowIndex] = cells;
    }
  }

  return { name, rows: densify(rows), merges: parseMerges(xml) };
}

function readCellValue(attributes: string, body: string, sharedStrings: string[]): string {
  const type = attributeValue(attributes, 't') ?? 'n';
  if (type === 'inlineStr') {
    return extractText(body);
  }

  const value = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
  if (!value) {
    return '';
  }
  const raw = decodeXmlText(value[1]);
  if (type !== 's') {
    return raw;
  }

  const index = Number(raw);
  return Number.isInteger(index) && index >= 0 && index < sharedStrings.length
    ? sharedStrings[index]
    : '';
}

function parseMerges(xml: string): CellRange[] {
  const merges: CellRange[] = [];
  for (const match of xml.matchAll(/<mergeCell\b[^>]*?\bref="([^"]+)"/g)) {
    const range = match[1].match(/^([A-Za-z]+)(\d+):([A-Za-z]+)(\d+)$/);
    if (!range) {
      continue;
    }
    merges.push({
      firstColumn: columnIndexOf(range[1]),
      firstRow: Number(range[2]) - 1,
      lastColumn: columnIndexOf(range[3]),
      lastRow: Number(range[4]) - 1,
    });
  }
  return merges;
}

/**
 * Пропущенные строки и столбцы Excel просто не записывает, из-за чего массивы
 * получаются разреженными: у них есть длина, но нет элементов в дырах. Такие
 * дыры молча пропускаются перебором вроде map/forEach, поэтому заполняются
 * пустыми строками сразу, а не в каждом месте использования.
 */
function densify(rows: string[][]): string[][] {
  const dense: string[][] = [];
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const cells = rows[rowIndex];
    if (!cells) {
      dense[rowIndex] = [];
      continue;
    }
    const denseCells: string[] = new Array<string>(cells.length);
    for (let columnIndex = 0; columnIndex < cells.length; columnIndex++) {
      denseCells[columnIndex] = cells[columnIndex] ?? '';
    }
    dense[rowIndex] = denseCells;
  }
  return dense;
}

/** «A» → 0, «Z» → 25, «AA» → 26. Номер строки в ссылке игнорируется. */
export function columnIndexOf(reference: string): number {
  const letters = reference.toUpperCase().match(/^[A-Z]+/);
  if (!letters) {
    return 0;
  }
  let index = 0;
  for (const letter of letters[0]) {
    index = index * 26 + (letter.charCodeAt(0) - 64);
  }
  return index - 1;
}

function attributeValue(attributes: string, name: string): string | null {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = attributes.match(new RegExp(`\\b${escapedName}="([^"]*)"`));
  return match ? decodeXmlText(match[1]) : null;
}

/**
 * Текст ячейки может быть разбит на форматированные фрагменты <r>, и каждый
 * несёт свой <t> — значение собирается из всех. Блоки <rPh> при этом
 * выбрасываются: это фонетические подсказки, а не часть значения.
 */
function extractText(fragment: string): string {
  const withoutPhonetics = fragment.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let text = '';
  for (const match of withoutPhonetics.matchAll(/<t\b[^>]*(?:\/>|>([\s\S]*?)<\/t>)/g)) {
    if (match[1] !== undefined) {
      text += decodeXmlText(match[1]);
    }
  }
  return text;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decodeXmlText(text: string): string {
  if (!text.includes('&')) {
    return text;
  }
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (entity, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      return String.fromCodePoint(Number.parseInt(body.slice(2), 16));
    }
    if (body.startsWith('#')) {
      return String.fromCodePoint(Number.parseInt(body.slice(1), 10));
    }
    return NAMED_ENTITIES[body] ?? entity;
  });
}

function directoryOf(path: string): string {
  const lastSlash = path.lastIndexOf('/');
  return lastSlash === -1 ? '' : path.slice(0, lastSlash);
}

function joinPath(directory: string, relative: string): string {
  return directory.length === 0 ? relative : `${directory}/${relative}`;
}

/** Приводит Target из .rels к имени записи внутри архива. */
function resolvePartPath(baseDirectory: string, target: string): string {
  if (target.startsWith('/')) {
    return target.slice(1);
  }
  const segments = baseDirectory.length === 0 ? [] : baseDirectory.split('/');
  for (const segment of target.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..') {
      segments.pop();
    } else {
      segments.push(segment);
    }
  }
  return segments.join('/');
}

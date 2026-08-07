import { createHash } from 'crypto';
import type { Contact, Phone } from '../shared/contact';
import type { CellRange, Worksheet } from './xlsx-workbook';

/**
 * Разбор листа телефонного справочника.
 *
 * Лист устроен так: строка-шапка задаёт столбцы, дальше идут строки-контакты, а
 * между ними — строки-заголовки разделов, у которых заполнен только один
 * столбец, а ФИО и телефоны пусты. Заголовки задают путь в оргструктуре для
 * всех следующих за ними контактов, пока не встретится следующий заголовок.
 */

type ColumnRole = 'fullName' | 'position' | 'areaCode' | 'phone';

interface PhoneColumn {
  index: number;
  label: string;
}

interface SheetLayout {
  fullName: number;
  position: number | null;
  areaCode: number | null;
  phones: PhoneColumn[];
  /** Индекс первой строки данных: сразу под шапкой. */
  firstDataRow: number;
}

/** Лист, в котором «поглощённые» объединением ячейки уже вычищены. */
interface MaskedSheet {
  rows: string[][];
  merges: CellRange[];
}

/**
 * Порядок важен: столбец относят к первой подошедшей роли. «Внутренний»
 * проверяется раньше «телефонного номера», потому что у объединённой шапки
 * «Телефонный номер» над парой столбцов оба подходят под телефон, и без
 * приоритета внутренний номер получил бы общую подпись группы.
 */
const HEADER_PATTERNS: { role: ColumnRole; pattern: RegExp; label?: string }[] = [
  { role: 'phone', pattern: /внутренн/, label: 'Внутренний' },
  { role: 'phone', pattern: /мобильн|сотов/, label: 'Мобильный' },
  { role: 'phone', pattern: /факс/, label: 'Факс' },
  { role: 'fullName', pattern: /ф\s*\.?\s*и\s*\.?\s*о|фамилия/ },
  { role: 'position', pattern: /должност/ },
  { role: 'areaCode', pattern: /индекс|^код(\s|$)/ },
  { role: 'phone', pattern: /городск|телефон|номер/, label: 'Городской' },
];

/** Сколько первых строк листа просматривается в поисках шапки. */
const HEADER_SEARCH_DEPTH = 20;

/** Шапка бывает двухэтажной: общая подпись группы и подписи её столбцов. */
const MAX_HEADER_ROWS = 2;

/**
 * Заголовок раздела верхнего уровня несёт в скобках служебный код
 * подразделения — «Управление делами (АБВН)». Это надёжнее форматирования:
 * шрифт и заливка у заголовков одного уровня в живых справочниках разъезжаются.
 */
const ORG_UNIT_CODE = /\([A-ZА-ЯЁ]{2,}[A-Za-zА-Яа-яЁё0-9.\-]*\)$/u;

/** Заголовки без кода различаются по слову, которым названа единица. */
const SUBUNIT_PREFIX = /^(отдел|сектор|группа|секретариат|бюро|лаборатория|участок)(\s|$)/u;
const SUBUNIT_SUFFIX = /(^|\s)(отдел|сектор|группа|центр|секретариат)$/u;

/**
 * Разбирает лист в контакты. Возвращает null, если шапку со столбцом ФИО найти
 * не удалось: такой лист вообще не похож на справочник, и его нужно отличать от
 * справочника без единой строки данных.
 */
export function parseContacts(sheet: Worksheet): Contact[] | null {
  const masked = maskMergedCells(sheet);
  const layout = detectLayout(masked);
  if (!layout) {
    return null;
  }

  const contacts: Contact[] = [];
  const idCounters = new Map<string, number>();
  let division = '';
  let department = '';

  for (let rowIndex = layout.firstDataRow; rowIndex < masked.rows.length; rowIndex++) {
    const row = masked.rows[rowIndex];
    const fullName = collapseSpaces(cellAt(row, layout.fullName));

    if (fullName.length === 0) {
      const heading = sectionHeading(row, layout);
      if (heading === null) {
        // Либо пустая строка, либо строка без ФИО, но с телефонами: искать по
        // ней нечем, а выдавать безымянный контакт — только мусорить в выдаче.
        continue;
      }
      if (isDivisionHeading(heading)) {
        division = heading;
        department = '';
      } else {
        department = heading;
      }
      continue;
    }

    // ФИО без единой буквы — не имя, а осколок разметки вроде количества
    // ставок в столбце: найти такой контакт по имени всё равно нельзя.
    if (!/\p{L}/u.test(fullName)) {
      continue;
    }

    const draft = {
      fullName,
      position: layout.position === null ? '' : collapseSpaces(cellAt(row, layout.position)),
      division,
      department,
      phones: readPhones(row, layout),
    };
    contacts.push({ id: buildId(draft, idCounters), ...draft });
  }

  return contacts;
}

function readPhones(row: string[], layout: SheetLayout): Phone[] {
  const phones: Phone[] = [];
  for (const column of layout.phones) {
    // Номер не нормализуется: в справочнике рядом живут внутренние «6-28» и
    // городские «840-24-27», и приведение к общему виду теряет смысл записи.
    const number = cellAt(row, column.index).trim();
    if (number.length === 0) {
      continue;
    }
    phones.push({ label: column.label, number: withAreaCode(row, layout, column, number) });
  }
  return phones;
}

/**
 * Столбец «индекс» держит код города отдельно от номера, и сам по себе он
 * бесполезен. Код приписывается к ближайшему телефонному столбцу справа —
 * именно к нему он относится в шапке.
 */
function withAreaCode(
  row: string[],
  layout: SheetLayout,
  column: PhoneColumn,
  number: string
): string {
  const areaCodeColumn = layout.areaCode;
  if (areaCodeColumn === null) {
    return number;
  }
  const nearestPhone = layout.phones.find((candidate) => candidate.index > areaCodeColumn);
  if (nearestPhone !== column) {
    return number;
  }
  const code = cellAt(row, areaCodeColumn).trim();
  return code.length === 0 ? number : `(${code}) ${number}`;
}

/**
 * Строка-заголовок раздела: ФИО пусто, телефонов и кода города нет, но что-то
 * написано. Проверка по телефонным столбцам, а не «ровно одна занятая ячейка»,
 * отсекает обрывки данных без ФИО, но с номерами — они не заголовки.
 */
function sectionHeading(row: string[], layout: SheetLayout): string | null {
  for (const column of layout.phones) {
    if (cellAt(row, column.index).trim().length > 0) {
      return null;
    }
  }
  if (layout.areaCode !== null && cellAt(row, layout.areaCode).trim().length > 0) {
    return null;
  }
  const text = collapseSpaces(row.map((cell) => cell ?? '').join(' '));
  return text.length === 0 ? null : text;
}

function isDivisionHeading(heading: string): boolean {
  if (ORG_UNIT_CODE.test(heading)) {
    return true;
  }
  const lowered = heading.toLowerCase();
  return !SUBUNIT_PREFIX.test(lowered) && !SUBUNIT_SUFFIX.test(lowered);
}

/**
 * Идентификатор считается от содержимого, а не от номера строки: вставка строки
 * в начало книги не должна переименовывать все контакты ниже — иначе фокус в
 * списке не переживёт переимпорт. Полные дубли различаются порядковым номером.
 */
function buildId(draft: Omit<Contact, 'id'>, counters: Map<string, number>): string {
  const key = [
    draft.fullName,
    draft.position,
    draft.division,
    draft.department,
    ...draft.phones.map((phone) => `${phone.label}=${phone.number}`),
  ].join(' ');

  const digest = createHash('sha1').update(key, 'utf-8').digest('hex').slice(0, 16);
  const seen = counters.get(digest) ?? 0;
  counters.set(digest, seen + 1);
  return seen === 0 ? digest : `${digest}-${seen}`;
}

function detectLayout(sheet: MaskedSheet): SheetLayout | null {
  const headerRow = findHeaderRow(sheet.rows);
  if (headerRow === null) {
    return null;
  }
  const headerRows = [headerRow];
  while (
    headerRows.length < MAX_HEADER_ROWS &&
    isHeaderContinuation(sheet.rows[headerRows[headerRows.length - 1] + 1])
  ) {
    headerRows.push(headerRows[headerRows.length - 1] + 1);
  }

  const width = Math.max(...headerRows.map((index) => sheet.rows[index]?.length ?? 0));
  const groupLabels = groupHeaderLabels(sheet, headerRows);

  const layout: SheetLayout = {
    fullName: -1,
    position: null,
    areaCode: null,
    phones: [],
    firstDataRow: headerRows[headerRows.length - 1] + 1,
  };

  for (let column = 0; column < width; column++) {
    const ownLabel = ownHeaderLabel(sheet, headerRows, column);
    const groupLabel = groupLabels.get(column) ?? '';
    const matched = classifyColumn(ownLabel, groupLabel);
    if (!matched) {
      continue;
    }

    if (matched.role === 'fullName' && layout.fullName === -1) {
      layout.fullName = column;
    } else if (matched.role === 'position' && layout.position === null) {
      layout.position = column;
    } else if (matched.role === 'areaCode' && layout.areaCode === null) {
      layout.areaCode = column;
    } else if (matched.role === 'phone') {
      layout.phones.push({ index: column, label: ownLabel || matched.label || 'Телефон' });
    }
  }

  return layout.fullName === -1 ? null : layout;
}

function classifyColumn(
  ownLabel: string,
  groupLabel: string
): { role: ColumnRole; label?: string } | null {
  const candidates = [ownLabel, groupLabel]
    .filter((text) => text.length > 0)
    .map((text) => text.toLowerCase());

  for (const { role, pattern, label } of HEADER_PATTERNS) {
    if (candidates.some((text) => pattern.test(text))) {
      return { role, label };
    }
  }
  return null;
}

/**
 * Собственная подпись столбца — та, что стоит ровно над ним. Ячейка,
 * растянутая объединением на несколько столбцов, сюда не попадает: она
 * подписывает группу, а не столбец.
 */
function ownHeaderLabel(sheet: MaskedSheet, headerRows: number[], column: number): string {
  for (const rowIndex of headerRows) {
    const text = collapseSpaces(cellAt(sheet.rows[rowIndex], column));
    if (text.length === 0) {
      continue;
    }
    const range = mergeCovering(sheet, rowIndex, column);
    if (!range || range.firstColumn === range.lastColumn) {
      return text;
    }
  }
  return '';
}

/**
 * Подпись, растянутая объединением на несколько столбцов, описывает группу, а
 * не конкретный столбец: «Телефонный номер» над парой «городской/внутренний».
 * Она годится, чтобы понять, что столбец телефонный, но не как его подпись.
 */
function groupHeaderLabels(sheet: MaskedSheet, headerRows: number[]): Map<number, string> {
  const labels = new Map<number, string>();
  for (const rowIndex of headerRows) {
    const row = sheet.rows[rowIndex] ?? [];
    for (let column = 0; column < row.length; column++) {
      const range = mergeCovering(sheet, rowIndex, column);
      if (!range || range.firstColumn === range.lastColumn) {
        continue;
      }
      const text = collapseSpaces(cellAt(sheet.rows[range.firstRow], range.firstColumn));
      if (text.length > 0 && !labels.has(column)) {
        labels.set(column, text);
      }
    }
  }
  return labels;
}

function findHeaderRow(grid: string[][]): number | null {
  const fullNamePattern = HEADER_PATTERNS.find((entry) => entry.role === 'fullName')!.pattern;
  const depth = Math.min(grid.length, HEADER_SEARCH_DEPTH);
  for (let rowIndex = 0; rowIndex < depth; rowIndex++) {
    const row = grid[rowIndex] ?? [];
    if (row.some((cell) => fullNamePattern.test(collapseSpaces(cell).toLowerCase()))) {
      return rowIndex;
    }
  }
  return null;
}

/**
 * Второй этаж шапки: в строке что-то есть, и всё, что в ней есть, — подписи
 * столбцов. Строка-заголовок раздела («Руководство») ни под одну подпись не
 * подходит и шапку не продолжает.
 */
function isHeaderContinuation(row: string[] | undefined): boolean {
  if (!row) {
    return false;
  }
  const filled = row.map(collapseSpaces).filter((text) => text.length > 0);
  if (filled.length === 0) {
    return false;
  }
  return filled.every((text) =>
    HEADER_PATTERNS.some(({ pattern }) => pattern.test(text.toLowerCase()))
  );
}

/**
 * В объединённой ячейке значение хранится только в левой верхней клетке, а
 * остальные клетки диапазона на экране не существуют. В файле в них при этом
 * может лежать мусор от прошлых правок, и без очистки он читался бы как данные.
 */
function maskMergedCells(sheet: Worksheet): MaskedSheet {
  const rows = sheet.rows.map((row) => [...row]);
  for (const range of sheet.merges) {
    for (let rowIndex = range.firstRow; rowIndex <= range.lastRow; rowIndex++) {
      const row = rows[rowIndex];
      if (!row) {
        continue;
      }
      for (let column = range.firstColumn; column <= range.lastColumn; column++) {
        if (rowIndex !== range.firstRow || column !== range.firstColumn) {
          row[column] = '';
        }
      }
    }
  }
  return { rows, merges: sheet.merges };
}

function mergeCovering(sheet: MaskedSheet, row: number, column: number): CellRange | null {
  return (
    sheet.merges.find(
      (range) =>
        row >= range.firstRow &&
        row <= range.lastRow &&
        column >= range.firstColumn &&
        column <= range.lastColumn
    ) ?? null
  );
}

function cellAt(row: string[] | undefined, column: number): string {
  return row?.[column] ?? '';
}

function collapseSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

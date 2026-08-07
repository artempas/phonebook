import { existsSync } from 'fs';
import { readFile } from 'fs/promises';
import { extname } from 'path';
import type { Contact } from '../shared/contact';
import { parseContacts } from './phonebook-sheet';
import { readWorkbook, XlsxError, type Worksheet } from './xlsx-workbook';
import { ZipError } from './zip-archive';

export class ImportError extends Error {}

/**
 * Единственный модуль, знающий про .xlsx снаружи: читает книгу, находит в ней
 * лист телефонного справочника и отдаёт контакты. Всё, что пошло не так,
 * превращается в ImportError с текстом для пользователя, — вызывающая сторона
 * показывает его в окне настроек как есть.
 */
export async function importContacts(path: string): Promise<Contact[]> {
  if (!existsSync(path)) {
    throw new ImportError(`Файл не найден: ${path}`);
  }
  if (extname(path).toLowerCase() !== '.xlsx') {
    throw new ImportError(`Ожидается файл .xlsx: ${path}`);
  }

  let content: Buffer;
  try {
    content = await readFile(path);
  } catch (error) {
    throw new ImportError(`Не удалось прочитать файл: ${describe(error)}`);
  }

  let worksheets: Worksheet[];
  try {
    worksheets = readWorkbook(content);
  } catch (error) {
    if (error instanceof ZipError || error instanceof XlsxError) {
      throw new ImportError(`Файл не похож на книгу Excel: ${error.message}`);
    }
    throw new ImportError(`Не удалось разобрать книгу Excel: ${describe(error)}`);
  }

  // Справочник не обязан лежать на первом листе, поэтому просматриваются все.
  // Лист с шапкой, но без строк, тоже считается ответом: пустой результат
  // приведёт к понятному «не найдено ни одного контакта», а не к жалобе на
  // отсутствие столбца ФИО, которого на самом деле нет только на других листах.
  let firstRecognised: Contact[] | null = null;
  for (const sheet of worksheets) {
    const contacts = parseContacts(sheet);
    if (contacts === null) {
      continue;
    }
    if (contacts.length > 0) {
      return contacts;
    }
    firstRecognised ??= contacts;
  }

  if (firstRecognised !== null) {
    return firstRecognised;
  }
  throw new ImportError(
    'В книге не найден лист телефонного справочника: нужен столбец с заголовком «Ф.И.О.»'
  );
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

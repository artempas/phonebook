import { inflateRawSync } from 'zlib';

export class ZipError extends Error {}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;

const EOCD_SIZE = 22;
const CENTRAL_HEADER_SIZE = 46;
const LOCAL_HEADER_SIZE = 30;

const METHOD_STORE = 0;
const METHOD_DEFLATE = 8;

// Поля, в которые ZIP64 записывает заглушку вместо настоящего значения.
const ZIP64_PLACEHOLDER_32 = 0xffffffff;
const ZIP64_PLACEHOLDER_16 = 0xffff;

interface EntryLocation {
  method: number;
  compressedSize: number;
  localHeaderOffset: number;
}

/**
 * .xlsx — это ZIP с XML внутри, поэтому распаковка нужна ещё до любого разбора
 * таблицы. Читается только то, что встречается в книгах Excel: сжатие deflate
 * или его отсутствие, без шифрования и без ZIP64.
 */
export class ZipArchive {
  private readonly entries = new Map<string, EntryLocation>();

  constructor(private readonly archive: Buffer) {
    this.readCentralDirectory();
  }

  get names(): string[] {
    return [...this.entries.keys()];
  }

  /** Содержимое записи как UTF-8 текст или null, если такой записи нет. */
  readText(name: string): string | null {
    const data = this.read(name);
    return data === null ? null : stripByteOrderMark(data.toString('utf-8'));
  }

  read(name: string): Buffer | null {
    const entry = this.entries.get(name);
    if (!entry) {
      return null;
    }
    return this.extract(name, entry);
  }

  private readCentralDirectory(): void {
    const eocd = this.findEndOfCentralDirectory();
    const entryCount = this.archive.readUInt16LE(eocd + 10);
    const directorySize = this.archive.readUInt32LE(eocd + 12);
    const directoryOffset = this.archive.readUInt32LE(eocd + 16);

    if (
      entryCount === ZIP64_PLACEHOLDER_16 ||
      directorySize === ZIP64_PLACEHOLDER_32 ||
      directoryOffset === ZIP64_PLACEHOLDER_32
    ) {
      throw new ZipError('Архив в формате ZIP64 не поддерживается');
    }
    if (directoryOffset + directorySize > this.archive.length) {
      throw new ZipError('Центральный каталог архива выходит за границы файла');
    }

    let cursor = directoryOffset;
    for (let index = 0; index < entryCount; index++) {
      if (
        cursor + CENTRAL_HEADER_SIZE > this.archive.length ||
        this.archive.readUInt32LE(cursor) !== CENTRAL_HEADER_SIGNATURE
      ) {
        throw new ZipError('Повреждён центральный каталог архива');
      }

      const method = this.archive.readUInt16LE(cursor + 10);
      const compressedSize = this.archive.readUInt32LE(cursor + 20);
      const nameLength = this.archive.readUInt16LE(cursor + 28);
      const extraLength = this.archive.readUInt16LE(cursor + 30);
      const commentLength = this.archive.readUInt16LE(cursor + 32);
      const localHeaderOffset = this.archive.readUInt32LE(cursor + 42);
      const nameStart = cursor + CENTRAL_HEADER_SIZE;
      const name = this.archive.toString('utf-8', nameStart, nameStart + nameLength);

      cursor = nameStart + nameLength + extraLength + commentLength;

      // Каталоги внутри архива значений не несут, а имя с завершающим слэшем
      // столкнулось бы с поиском частей по точному имени.
      if (!name.endsWith('/')) {
        this.entries.set(name, { method, compressedSize, localHeaderOffset });
      }
    }
  }

  /**
   * Сигнатура конца каталога ищется с конца файла: перед ней может стоять
   * комментарий архива длиной до 65535 байт, поэтому фиксированного смещения у
   * неё нет.
   */
  private findEndOfCentralDirectory(): number {
    if (this.archive.length < EOCD_SIZE) {
      throw new ZipError('Файл слишком мал для ZIP-архива');
    }
    const earliest = Math.max(0, this.archive.length - EOCD_SIZE - 0xffff);
    for (let offset = this.archive.length - EOCD_SIZE; offset >= earliest; offset--) {
      if (this.archive.readUInt32LE(offset) === EOCD_SIGNATURE) {
        return offset;
      }
    }
    throw new ZipError('Файл не является ZIP-архивом');
  }

  /**
   * Размер сжатых данных берётся из центрального каталога, а не из локального
   * заголовка: при потоковой записи локальные поля размеров остаются нулями, а
   * настоящие значения уезжают в дескриптор после данных.
   */
  private extract(name: string, entry: EntryLocation): Buffer {
    const { localHeaderOffset } = entry;
    if (
      localHeaderOffset + LOCAL_HEADER_SIZE > this.archive.length ||
      this.archive.readUInt32LE(localHeaderOffset) !== LOCAL_HEADER_SIGNATURE
    ) {
      throw new ZipError(`Повреждён заголовок записи архива: ${name}`);
    }

    const nameLength = this.archive.readUInt16LE(localHeaderOffset + 26);
    const extraLength = this.archive.readUInt16LE(localHeaderOffset + 28);
    const start = localHeaderOffset + LOCAL_HEADER_SIZE + nameLength + extraLength;
    const end = start + entry.compressedSize;
    if (end > this.archive.length) {
      throw new ZipError(`Данные записи выходят за границы архива: ${name}`);
    }

    const payload = this.archive.subarray(start, end);
    if (entry.method === METHOD_STORE) {
      return Buffer.from(payload);
    }
    if (entry.method !== METHOD_DEFLATE) {
      throw new ZipError(`Неподдерживаемый метод сжатия (${entry.method}): ${name}`);
    }
    try {
      return inflateRawSync(payload);
    } catch {
      throw new ZipError(`Не удалось распаковать запись архива: ${name}`);
    }
  }
}

/**
 * Excel сохраняет части книги с BOM. Незаметный первый символ ломает разбор
 * XML-объявления и сравнение имён, поэтому снимается сразу при чтении.
 */
function stripByteOrderMark(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import { isContact, type Contact } from '../shared/contact';

export const CURRENT_SCHEMA_VERSION = 1;

interface ManualContactFile {
  schemaVersion: number;
  contacts: Contact[];
}

/**
 * Контакты, созданные руками в приложении. Лежат ОТДЕЛЬНО от импортированного
 * кэша, а не в нём: переимпорт книги полностью заменяет содержимое кэша, и
 * добавленный вручную контакт исчез бы при первом же обновлении файла-источника
 * — молча, вместе с тем единственным местом, где он был записан.
 */
export class ManualContactStore {
  constructor(private readonly filePath: string) {}

  load(): Contact[] {
    if (!existsSync(this.filePath)) {
      return [];
    }

    let raw: string;
    try {
      raw = readFileSync(this.filePath, 'utf-8');
    } catch {
      // Файл не удалось прочитать (занят антивирусом, вторым процессом) — это
      // не повреждение, поэтому в карантин не отправляем: на следующем запуске
      // содержимое может прочитаться как ни в чём не бывало.
      return [];
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // А вот это настоящее повреждение, и следующий save() перезапишет файл
      // поверх. Откладываем копию в .bak — ровно как ContactRepository и
      // SettingsStore: восстановить эти контакты больше нечем, они не
      // выводятся ни из какого файла-источника.
      this.quarantine();
      return [];
    }

    const record = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<
      string,
      unknown
    >;
    if (record.schemaVersion !== CURRENT_SCHEMA_VERSION || !Array.isArray(record.contacts)) {
      this.quarantine();
      return [];
    }

    // Негодные записи отбрасываются поштучно, а не роняют весь файл: одна
    // испорченная строка не повод потерять остальные добавленные контакты.
    return record.contacts.filter((entry): entry is Contact => isContact(entry));
  }

  save(contacts: Contact[]): void {
    const file: ManualContactFile = { schemaVersion: CURRENT_SCHEMA_VERSION, contacts };
    mkdirSync(dirname(this.filePath), { recursive: true });
    // Через временный файл и rename, как в ContactRepository: обрыв записи не
    // должен оставить на месте списка обрезанный JSON.
    const tempPath = `${this.filePath}.tmp`;
    writeFileSync(tempPath, JSON.stringify(file, null, 2), 'utf-8');
    renameSync(tempPath, this.filePath);
  }

  private quarantine(): void {
    const bakPath = `${this.filePath}.bak`;
    try {
      if (existsSync(bakPath)) {
        rmSync(bakPath);
      }
      renameSync(this.filePath, bakPath);
    } catch {
      // Не удалось отложить битый файл — не повод падать на старте.
    }
  }
}

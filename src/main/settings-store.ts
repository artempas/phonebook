import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { dirname } from 'path';
import { defaultSettings, type Settings } from '../shared/settings';

export type AutostartSetter = (enabled: boolean) => void;

export class SettingsStore {
  constructor(
    private readonly settingsFilePath: string,
    private readonly setAutostart: AutostartSetter = () => {}
  ) {}

  load(): Settings {
    const defaults = defaultSettings(process.platform);
    if (!existsSync(this.settingsFilePath)) {
      return { ...defaults };
    }

    let raw: string;
    try {
      raw = readFileSync(this.settingsFilePath, 'utf-8');
    } catch {
      // Не удалось прочитать файл (занят антивирусом и т.п.) — не значит, что
      // он повреждён, поэтому в карантин не отправляем: на следующем запуске
      // содержимое может прочитаться как ни в чём не бывало.
      return { ...defaults };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // А вот это уже настоящее повреждение: хоткей и автозапуск пользователя
      // иначе терялись бы без следа при следующем save(), который переписал бы
      // файл дефолтами. ContactRepository откладывает свой кэш в .bak ровно
      // по той же причине — здесь то же самое, лучшими усилиями.
      this.quarantine();
      return { ...defaults };
    }

    // Распарсилось, но не объект (например, `42` или `null`) — это не
    // повреждение файла, а просто неожиданная форма; ниже и так возвращаются
    // дефолты на каждое поле.
    const record = (
      typeof parsed === 'object' && parsed !== null ? parsed : {}
    ) as Record<string, unknown>;

    return {
      hotkey: typeof record.hotkey === 'string' ? record.hotkey : defaults.hotkey,
      autostart: typeof record.autostart === 'boolean' ? record.autostart : defaults.autostart,
      sourcePath:
        typeof record.sourcePath === 'string' ? record.sourcePath : defaults.sourcePath,
    };
  }

  save(settings: Settings): void {
    mkdirSync(dirname(this.settingsFilePath), { recursive: true });
    // В отличие от ContactRepository, здесь пишем файл напрямую, без временного
    // файла и rename: настройки дёшево пересоздать заново, а частичная запись
    // и так покрывается поштучными дефолтами при загрузке — усложнять запись
    // ради атомарности не имеет смысла.
    writeFileSync(this.settingsFilePath, JSON.stringify(settings, null, 2), 'utf-8');
    this.setAutostart(settings.autostart);
  }

  // Тот же приём, что ContactRepository.quarantine(): переименовать битый файл
  // в .bak лучшими усилиями. Сбой переименования (например, .bak занят) — не
  // повод падать на старте; load() и так уже возвращает дефолты в этом случае.
  private quarantine(): void {
    const bakPath = `${this.settingsFilePath}.bak`;
    try {
      if (existsSync(bakPath)) {
        rmSync(bakPath);
      }
      renameSync(this.settingsFilePath, bakPath);
    } catch {
      // Не удалось отложить битый файл — не повод падать на старте.
    }
  }
}

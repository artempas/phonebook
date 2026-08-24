import { BrowserWindow } from 'electron';
import { join } from 'path';
import type { DuplicateContactPair } from '../shared/duplicate-contacts';

const PRELOAD = join(__dirname, '..', 'preload', 'preload.js');
const RENDERER_INDEX = join(__dirname, '..', 'renderer', 'browser', 'index.html');

/**
 * Окно со списком возможных дублей: контактов, которые импорт только что
 * принёс под тем же именем, что уже носит контакт, заведённый вручную.
 * Отдельное окно, а не часть окна настроек: реимпорт срабатывает и из меню
 * трея («Переимпортировать»), когда окна настроек вообще не открыто.
 *
 * Устроена как ContactWindow/SetupWindow: singleton, ссылка на окно
 * обнуляется только слушателем 'closed', чтобы close() всегда указывал на
 * реально открытое окно.
 */
export class DuplicatesWindow {
  private window: BrowserWindow | null = null;
  private pairs: DuplicateContactPair[] = [];

  get browserWindow(): BrowserWindow | null {
    return this.window;
  }

  /** Дубли, с которыми открыли текущее (или последнее) окно. */
  get currentPairs(): DuplicateContactPair[] {
    return this.pairs;
  }

  open(pairs: DuplicateContactPair[]): void {
    if (this.window) {
      // Список уже открытого окна намеренно не подменяем: страница читает его
      // один раз при загрузке (как ContactWindow — имя, SetupWindow — режим).
      // Повторный реимпорт за то время, что это окно висит на экране, —
      // редкий случай, и потерять его не жалко: список дублей не то, что
      // пользователь успел сам набрать.
      this.window.focus();
      return;
    }

    this.pairs = pairs;
    // Захвачено в локальную переменную по той же причине, что в SetupWindow:
    // событие 'closed' окна A может долететь после того, как open() создал
    // окно B, и колбэк A затёр бы ссылку на живое окно B.
    const created = new BrowserWindow({
      width: 560,
      height: 480,
      show: true,
      resizable: true,
      autoHideMenuBar: true,
      title: 'Адресная книга — возможные дубли',
      webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false },
    });
    this.window = created;

    created.loadFile(RENDERER_INDEX, { hash: '/duplicates' });

    created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    created.webContents.on('will-navigate', (event) => event.preventDefault());

    created.on('closed', () => {
      if (this.window === created) {
        this.window = null;
      }
    });
  }

  close(): void {
    this.window?.close();
  }
}

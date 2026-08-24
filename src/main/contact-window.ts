import { BrowserWindow } from 'electron';
import { join } from 'path';

const PRELOAD = join(__dirname, '..', 'preload', 'preload.js');
const RENDERER_INDEX = join(__dirname, '..', 'renderer', 'browser', 'index.html');

/**
 * Окно создания контакта. Отдельное окно, а не форма внутри панели поиска:
 * панель скрывается по потере фокуса (PopupWindow), и набранный, но не
 * сохранённый контакт исчезал бы от одного случайного клика мимо.
 *
 * Устроено как SetupWindow: singleton, ссылка на окно обнуляется только
 * слушателем 'closed', чтобы close() всегда указывал на реально открытое окно.
 */
export class ContactWindow {
  private window: BrowserWindow | null = null;
  private name = '';

  get browserWindow(): BrowserWindow | null {
    return this.window;
  }

  /** Имя, с которым открыли окно: страница подставляет его в поле Ф.И.О. */
  get initialName(): string {
    return this.name;
  }

  open(initialName: string): void {
    if (this.window) {
      // Имя уже открытого окна намеренно не переписываем: страница читает его
      // один раз при загрузке, и новое значение всё равно не доехало бы до
      // поля — зато затёрло бы то, что пользователь успел набрать сам.
      this.window.focus();
      return;
    }

    this.name = initialName;
    // Захвачено в локальную переменную по той же причине, что в SetupWindow:
    // событие 'closed' окна A может долететь после того, как open() создал
    // окно B, и колбэк A затёр бы ссылку на живое окно B.
    const created = new BrowserWindow({
      width: 520,
      height: 600,
      show: true,
      // В отличие от настроек, окно можно тянуть: телефонных строк у контакта
      // произвольное количество, и на фиксированной высоте форма упиралась бы
      // в собственную прокрутку.
      resizable: true,
      autoHideMenuBar: true,
      title: 'Адресная книга — новый контакт',
      webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false },
    });
    this.window = created;

    created.loadFile(RENDERER_INDEX, { hash: '/contact' });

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

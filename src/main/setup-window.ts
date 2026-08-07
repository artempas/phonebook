import { BrowserWindow } from 'electron';
import { join } from 'path';
import type { SetupMode } from '../shared/ipc';

const PRELOAD = join(__dirname, '..', 'preload', 'preload.js');
const RENDERER_INDEX = join(__dirname, '..', 'renderer', 'browser', 'index.html');

export class SetupWindow {
  private window: BrowserWindow | null = null;
  private mode: SetupMode = 'settings';

  get isOpen(): boolean {
    return this.window !== null;
  }

  get browserWindow(): BrowserWindow | null {
    return this.window;
  }

  get currentMode(): SetupMode {
    return this.mode;
  }

  open(mode: SetupMode): void {
    if (this.window) {
      // Режим уже открытого окна намеренно не переписываем: страница читает
      // его один раз при загрузке и не умеет перерисоваться на лету, а
      // экран первого запуска не должен уступать место обычным настройкам,
      // пока файл-источник и хоткей не настроены — иначе currentMode и то,
      // что видит пользователь, разойдутся.
      this.window.focus();
      return;
    }

    this.mode = mode;
    // Захвачено в локальную переменную, а не читается через this.window внутри
    // колбэка 'closed': open() может успеть создать окно B раньше, чем событие
    // 'closed' окна A долетит (см. close() ниже, где больше нет немедленного
    // обнуления this.window). Без локальной ссылки колбэк A затирал бы ссылку
    // на уже открытое окно B, и оно оставалось бы недостижимым для close() и
    // window-all-closed — висящим на экране навсегда.
    const created = new BrowserWindow({
      width: 520,
      height: 420,
      show: true,
      resizable: false,
      autoHideMenuBar: true,
      title: 'Адресная книга — настройки',
      webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false },
    });
    this.window = created;

    created.loadFile(RENDERER_INDEX, { hash: '/setup' });

    // Весь контент сегодня локальный, но панель скоро будет показывать
    // произвольные строки из пользовательского Excel-файла — оборона на
    // будущее, а не реакция на уже случившееся.
    created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    created.webContents.on('will-navigate', (event) => event.preventDefault());

    created.on('closed', () => {
      if (this.window === created) {
        this.window = null;
      }
    });
  }

  close(): void {
    // Обнуление this.window больше не происходит здесь: только слушатель
    // 'closed' выше — с ним связь всегда указывает на РЕАЛЬНО открытое окно,
    // а не на то, что уже попросили закрыть.
    this.window?.close();
  }
}

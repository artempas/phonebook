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
    this.mode = mode;
    if (this.window) {
      // TODO(Task 6): если рендерер читает режим только один раз при загрузке,
      // здесь нужно ещё уведомить уже открытую страницу об изменении режима —
      // иначе UI останется на старом режиме при повторном open() поверх
      // показанного окна.
      this.window.focus();
      return;
    }

    this.window = new BrowserWindow({
      width: 520,
      height: 420,
      show: true,
      resizable: false,
      title: 'Адресная книга — настройки',
      webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false },
    });

    this.window.loadFile(RENDERER_INDEX, { hash: '/setup' });
    this.window.on('closed', () => {
      this.window = null;
    });
  }

  close(): void {
    this.window?.close();
    this.window = null;
  }
}

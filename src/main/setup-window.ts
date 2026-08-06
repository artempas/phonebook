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
    this.window = new BrowserWindow({
      width: 520,
      height: 420,
      show: true,
      resizable: false,
      title: 'Адресная книга — настройки',
      webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false },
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

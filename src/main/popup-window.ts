import { BrowserWindow, screen } from 'electron';
import { join } from 'path';
import { release } from 'os';
import { IPC_CHANNELS } from '../shared/ipc';
import { backgroundOptions } from './window-appearance';

const PRELOAD = join(__dirname, '..', 'preload', 'preload.js');
const RENDERER_INDEX = join(__dirname, '..', 'renderer', 'browser', 'index.html');

const WIDTH = 620;
const HEIGHT = 420;

export class PopupWindow {
  readonly browserWindow: BrowserWindow;

  constructor(private readonly hideOnBlur: boolean) {
    this.browserWindow = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      ...backgroundOptions(process.platform, release()),
      webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false },
    });

    this.browserWindow.loadFile(RENDERER_INDEX, { hash: '/search' });

    // Весь контент сегодня локальный, но панель скоро будет показывать
    // произвольные строки из пользовательского Excel-файла — оборона на
    // будущее, а не реакция на уже случившееся.
    this.browserWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.browserWindow.webContents.on('will-navigate', (event) => event.preventDefault());

    if (this.hideOnBlur) {
      this.browserWindow.on('blur', () => this.hide());
    }
  }

  show(): void {
    this.centerOnActiveScreen();
    this.browserWindow.show();
    this.browserWindow.focus();
    this.sendFocusAndSelect();
  }

  hide(): void {
    if (this.browserWindow.isVisible()) {
      this.browserWindow.hide();
    }
  }

  private sendFocusAndSelect(): void {
    const { webContents } = this.browserWindow;
    // Первый вызов может прийти раньше, чем страница загрузилась: тогда
    // сообщение потерялось бы молча и поле ввода осталось бы без фокуса.
    if (webContents.isLoading()) {
      webContents.once('did-finish-load', () => {
        webContents.send(IPC_CHANNELS.focusAndSelect);
      });
      return;
    }
    webContents.send(IPC_CHANNELS.focusAndSelect);
  }

  private centerOnActiveScreen(): void {
    const cursor = screen.getCursorScreenPoint();
    const { workArea } = screen.getDisplayNearestPoint(cursor);
    const x = Math.round(workArea.x + (workArea.width - WIDTH) / 2);
    const y = Math.round(workArea.y + (workArea.height - HEIGHT) / 2);
    this.browserWindow.setBounds({ x, y, width: WIDTH, height: HEIGHT });
  }
}

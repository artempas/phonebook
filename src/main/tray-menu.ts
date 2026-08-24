import { app, Menu, Notification, Tray } from 'electron';
import { join } from 'path';

const ICON_PATH = join(__dirname, 'assets', 'tray-icon.png');

export interface TrayDeps {
  onShowSearch(): void;
  onAddContact(): void;
  onOpenSettings(): void;
  onReimport(): void;
}

export class TrayMenu {
  private readonly tray: Tray;

  constructor(deps: TrayDeps) {
    this.tray = new Tray(ICON_PATH);
    this.tray.setToolTip('Адресная книга');
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Показать поиск', click: () => deps.onShowSearch() },
        { label: 'Добавить контакт…', click: () => deps.onAddContact() },
        { label: 'Настройки', click: () => deps.onOpenSettings() },
        { label: 'Переимпортировать', click: () => deps.onReimport() },
        { type: 'separator' },
        { label: 'Выход', click: () => app.quit() },
      ])
    );
    this.tray.on('click', () => deps.onShowSearch());
  }

  notify(title: string, body: string): void {
    if (Notification.isSupported()) {
      new Notification({ title, body }).show();
    }
  }

  destroy(): void {
    this.tray.destroy();
  }
}

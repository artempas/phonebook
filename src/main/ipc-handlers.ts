import { dialog, ipcMain, BrowserWindow } from 'electron';
import { IPC_CHANNELS, type ImportResult, type SaveResult, type SetupMode } from '../shared/ipc';
import type { Settings } from '../shared/settings';
import type { AppContext } from './app-context';
import type { PopupWindow } from './popup-window';
import type { SetupWindow } from './setup-window';

export interface IpcDeps {
  context: AppContext;
  popup: PopupWindow;
  setup: SetupWindow;
  onHotkeyPressed: () => void;
  setupMode: () => SetupMode;
}

export function registerIpcHandlers(deps: IpcDeps): void {
  const { context, popup, setup } = deps;

  ipcMain.handle(IPC_CHANNELS.getContacts, () => context.contacts);

  ipcMain.handle(IPC_CHANNELS.getSettings, () => context.settings.load());

  ipcMain.handle(IPC_CHANNELS.getSetupMode, () => deps.setupMode());

  ipcMain.handle(IPC_CHANNELS.saveSettings, (_event, settings: Settings): SaveResult => {
    const applied = context.hotkeys.apply(settings.hotkey, deps.onHotkeyPressed);
    if (!applied) {
      return { ok: false, error: `Не удалось назначить комбинацию ${settings.hotkey}` };
    }
    context.settings.save(settings);
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.tryHotkey, (_event, accelerator: string) =>
    context.hotkeys.test(accelerator)
  );

  ipcMain.handle(IPC_CHANNELS.pickSourceFile, async (event): Promise<ImportResult> => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    const result = owner
      ? await dialog.showOpenDialog(owner, {
          properties: ['openFile'],
          filters: [{ name: 'Excel', extensions: ['xlsx'] }],
        })
      : await dialog.showOpenDialog({
          properties: ['openFile'],
          filters: [{ name: 'Excel', extensions: ['xlsx'] }],
        });

    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, error: 'Выбор файла отменён' };
    }
    return context.runImport(result.filePaths[0]);
  });

  ipcMain.handle(IPC_CHANNELS.reimport, async (): Promise<ImportResult> => {
    const { sourcePath } = context.settings.load();
    if (sourcePath.length === 0) {
      return { ok: false, error: 'Файл-источник ещё не выбран' };
    }
    return context.runImport(sourcePath);
  });

  ipcMain.on(IPC_CHANNELS.hide, (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (owner === popup.browserWindow) {
      popup.hide();
    } else {
      setup.close();
    }
  });

  context.onContactsChanged((contacts) => {
    popup.browserWindow.webContents.send(IPC_CHANNELS.contactsChanged, contacts);
  });
}

import { app, dialog, globalShortcut } from 'electron';
import { join } from 'path';
import { AppContext } from './app-context';
import { registerIpcHandlers } from './ipc-handlers';
import { PopupWindow } from './popup-window';
import { SetupWindow } from './setup-window';
import { TrayMenu } from './tray-menu';
import { importContacts } from './excel-importer';
import type { SetupMode } from '../shared/ipc';

const isDev = !app.isPackaged;
const isE2E = process.env.PHONEBOOK_E2E === '1';

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
}

app.whenReady().then(() => {
  const userData = app.getPath('userData');

  const context = new AppContext({
    cacheFilePath: join(userData, 'contacts.json'),
    settingsFilePath: join(userData, 'settings.json'),
    shortcuts: globalShortcut,
    importer: importContacts,
    setAutostart: (enabled) => app.setLoginItemSettings({ openAtLogin: enabled }),
  });

  const initState = context.initialize();

  // Сохранённое значение автозапуска применяется на старте, а не только при
  // сохранении настроек: иначе запись в автозагрузке, снятая извне, никогда
  // не восстановится, а состояние на диске перестанет соответствовать системе.
  app.setLoginItemSettings({ openAtLogin: context.settings.load().autostart });

  const popup = new PopupWindow(!isDev && !isE2E);
  const setup = new SetupWindow();
  let setupMode: SetupMode = initState === 'ready' ? 'settings' : 'first-run';

  const showSearch = () => popup.show();
  const openSettings = (mode: SetupMode) => {
    setupMode = mode;
    setup.open(mode);
  };

  // Значок в трее — единственная постоянно видимая поверхность приложения, и на
  // него же опирается запасной путь для Wayland (Task 7). Конструктор Tray может
  // бросить исключение при отсутствующей или повреждённой иконке; если это
  // случится необработанным, упадёт весь процесс main ещё на старте, и
  // пользователь не получит вообще ничего. Поэтому tray здесь — не гарантированный
  // объект, а `TrayMenu | null`, и обращение к нему всюду идёт через notify(),
  // единственный шов, который терпит отсутствие трея, вместо разбросанных по коду
  // проверок `if (tray)`.
  let tray: TrayMenu | null = null;
  const notify = (title: string, body: string): void => {
    tray?.notify(title, body);
  };

  try {
    tray = new TrayMenu({
      onShowSearch: showSearch,
      onOpenSettings: () => openSettings('settings'),
      onReimport: async () => {
        const { sourcePath } = context.settings.load();
        if (sourcePath.length === 0) {
          openSettings('settings');
          return;
        }
        const result = await context.runImport(sourcePath);
        notify(
          'Адресная книга',
          result.ok
            ? `Импортировано контактов: ${result.contactCount}`
            : `Импорт не удался: ${result.error}`
        );
      },
    });
  } catch (error) {
    // Без трея у пользователя должна остаться хоть одна видимая поверхность —
    // открываем окно настроек в уже вычисленном режиме (first-run/settings), и
    // причина должна быть видна сразу, а не потеряться в логе: tray.notify()
    // здесь бесполезен (трея нет). dialog.showErrorBox блокирует главный поток
    // до закрытия диалога — на Windows это откладывает открытие окна настроек и
    // регистрацию IPC до тех пор, пока пользователь его не закроет, то есть
    // именно то "неработающее приложение", которого мы избегаем. Поэтому здесь
    // асинхронный showMessageBox, который не блокирует остальной старт.
    const reason = error instanceof Error ? error.message : String(error);
    console.error('Не удалось создать значок в трее:', error);
    void dialog.showMessageBox({
      type: 'error',
      title: 'Адресная книга',
      message: 'Не удалось создать значок в системном трее',
      detail: `${reason}\nПриложение продолжит работу через окно настроек.`,
    });
    openSettings(setupMode);
  }

  registerIpcHandlers({
    context,
    popup,
    setup,
    onHotkeyPressed: showSearch,
    setupMode: () => setupMode,
  });

  if (initState === 'ready') {
    const settings = context.settings.load();
    const registered = context.hotkeys.apply(settings.hotkey, showSearch);
    if (!registered) {
      notify(
        'Адресная книга',
        `Комбинация ${settings.hotkey} занята. Назначьте другую в настройках.`
      );
      openSettings('settings');
    }
  } else {
    if (initState === 'corrupt-cache') {
      notify(
        'Адресная книга',
        'Кэш контактов повреждён и сохранён рядом как .bak. Выберите файл заново.'
      );
    }
    openSettings('first-run');
  }

  if (isE2E) {
    (globalThis as Record<string, unknown>).__phonebookTest = { showPopup: showSearch };
  }
});

app.on('second-instance', () => {
  // Второй запуск лишь пробуждает уже работающий экземпляр — окно покажет хоткей или трей.
});

app.on('window-all-closed', () => {
  // Приложение резидентное: закрытие окон его не завершает.
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

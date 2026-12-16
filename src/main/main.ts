import { app, dialog, globalShortcut } from 'electron';
import { join } from 'path';
import { AppContext } from './app-context';
import {
  importWithLocalChangesChoice,
  registerIpcHandlers,
  showImportDuplicates,
} from './ipc-handlers';
import { ContactWindow } from './contact-window';
import { DuplicatesWindow } from './duplicates-window';
import { PopupWindow } from './popup-window';
import { SetupWindow } from './setup-window';
import { TrayMenu } from './tray-menu';
import { importContacts } from './excel-importer';
import { planStartup } from './startup-policy';
import { IPC_CHANNELS, IMPORT_CANCELLED_ERROR, type SetupMode } from '../shared/ipc';
import type { Contact } from '../shared/contact';

const isDev = !app.isPackaged;
const isE2E = process.env.PHONEBOOK_E2E === '1';

// Заполняются внутри bootstrap(), когда соответствующие объекты уже
// существуют: обработчики second-instance/will-quit регистрируются раньше,
// чем существуют окна и трей.
let showSearchRef: (() => void) | null = null;
let trayRef: TrayMenu | null = null;

function bootstrap(): void {
  app
    .whenReady()
    .then(() => {
      const userData = app.getPath('userData');

      const context = new AppContext({
        cacheFilePath: join(userData, 'contacts.json'),
        settingsFilePath: join(userData, 'settings.json'),
        manualContactsFilePath: join(userData, 'manual-contacts.json'),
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
      const contactForm = new ContactWindow();
      const duplicates = new DuplicatesWindow();

      const showSearch = () => popup.show();
      showSearchRef = showSearch;
      const openSettings = (mode: SetupMode) => setup.open(mode);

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

      let trayError: string | null = null;
      try {
        tray = new TrayMenu({
          onShowSearch: showSearch,
          onAddContact: () => contactForm.open(''),
          onOpenSettings: () => openSettings('settings'),
          onReimport: async () => {
            const { sourcePath } = context.settings.load();
            if (sourcePath.length === 0) {
              openSettings('settings');
              return;
            }
            const result = await importWithLocalChangesChoice(context, sourcePath, null);
            if (!result.ok && result.error === IMPORT_CANCELLED_ERROR) {
              // Пользователь сам отказался от импорта на вопрос о правках —
              // уведомление о «сбое» здесь было бы неуместно.
              return;
            }
            notify(
              'Адресная книга',
              result.ok
                ? `Импортировано контактов: ${result.contactCount}`
                : `Импорт не удался: ${result.error}`
            );
            showImportDuplicates(result, duplicates);
          },
        });
        trayRef = tray;
      } catch (error) {
        trayError = error instanceof Error ? error.message : String(error);
        console.error('Не удалось создать значок в трее:', error);
      }

      registerIpcHandlers({
        context,
        popup,
        setup,
        contactForm,
        duplicates,
        onHotkeyPressed: showSearch,
        notify,
      });

      let hotkeyRegistered = false;
      let hotkey = '';
      if (initState === 'ready') {
        const settings = context.settings.load();
        hotkey = settings.hotkey;
        hotkeyRegistered = context.hotkeys.apply(settings.hotkey, showSearch);
      }

      // Вся стартовая политика (что показать/сказать при повреждённом кэше,
      // занятом хоткее и сбое создания трея) решается planStartup() — она
      // чистая и покрыта unit-тестами отдельно. Здесь только исполняются
      // возвращённые действия.
      const actions = planStartup({ initState, hotkeyRegistered, hotkey, trayError });
      for (const action of actions) {
        if (action.kind === 'notify') {
          notify(action.title, action.body);
        } else if (action.kind === 'dialog') {
          // dialog.showErrorBox блокирует главный поток до закрытия диалога —
          // на Windows это откладывает открытие окна настроек и регистрацию
          // IPC до тех пор, пока пользователь его не закроет, то есть именно
          // то "неработающее приложение", которого мы избегаем. Поэтому здесь
          // асинхронный showMessageBox, который не блокирует остальной старт.
          void dialog.showMessageBox({
            type: 'error',
            title: 'Адресная книга',
            message: action.message,
            detail: action.detail,
          });
        } else {
          openSettings(action.mode);
        }
      }

      if (isE2E) {
        (globalThis as Record<string, unknown>).__phonebookTest = {
          showPopup: showSearch,
          // Тестовый крючок для проверки того, что переимпорт/пуш новых
          // контактов из main сохраняет фокус в панели поиска (см.
          // SearchPanelComponent.rerunQuery). Обходит настоящий Excel-импорт
          // и напрямую шлёт то же сообщение, что уходит после реального
          // реимпорта — доступно только под PHONEBOOK_E2E.
          pushContacts: (contacts: Contact[]) => {
            popup.browserWindow.webContents.send(IPC_CHANNELS.contactsChanged, contacts);
          },
          // Тестовый крючок для проверки дублей при импорте (см.
          // findManualDuplicates в shared): реальный runImport() без
          // подмены importer'а требует настоящего .xlsx на диске, а
          // конструировать его в e2e незачем — важно поведение вокруг
          // импорта, а не сам разбор Excel, который уже покрыт unit-тестами
          // phonebook-sheet.ts. Доступен только под PHONEBOOK_E2E.
          runImport: async (contacts: Contact[]) => {
            const result = await context.runImport('e2e-fixture.xlsx', async () => contacts);
            showImportDuplicates(result, duplicates);
            return result;
          },
        };
      }
    })
    .catch((error) => {
      // Если что-то в цепочке whenReady().then(...) бросит необработанным —
      // например, сбой, который planStartup() не предвидел, — процесс иначе
      // просто гаснет без единого окна и без объяснения. Диалог здесь может
      // не найти окна-владельца, но showMessageBox без него всё равно
      // показывает системное окно, а не падает.
      console.error('Не удалось запустить приложение:', error);
      void dialog.showMessageBox({
        type: 'error',
        title: 'Адресная книга',
        message: 'Не удалось запустить приложение',
        detail: error instanceof Error ? error.message : String(error),
      });
    });

  app.on('second-instance', () => {
    // Второй запуск — это запрос показать приложение: без основного окна
    // пользователь иначе не увидит вообще никакой реакции на повторный запуск.
    showSearchRef?.();
  });

  app.on('window-all-closed', () => {
    // Приложение резидентное: закрытие окон его не завершает.
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    // Без явного destroy() значок в трее на Windows может остаться висеть
    // после выхода из процесса ("призрачная" иконка) до перезапуска explorer.
    trayRef?.destroy();
  });
}

// app.quit() асинхронен и НЕ отменяет событие ready: без раннего выхода второй
// экземпляр успевал бы пройти весь bootstrap — открыть свои окна, тронуть те же
// contacts.json и settings.json и попытаться занять уже занятый им же хоткей,
// после чего сообщить пользователю, что комбинация недоступна, хотя на самом
// деле всё в порядке.
//
// В разработке и под e2e блокировка не запрашивается вовсе: забытый dev-процесс
// иначе молча гасит следующий запуск — на этом уже спотыкались при проверке
// собранного пакета. Проверять это внутри bootstrap() бессмысленно: туда
// попадает только владелец блокировки, и повторный запрос в том же процессе
// всегда успешен.
if (!isDev && !isE2E && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  bootstrap();
}

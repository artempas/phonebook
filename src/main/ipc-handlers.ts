import { dialog, ipcMain, BrowserWindow, type MessageBoxOptions } from 'electron';
import {
  IMPORT_CANCELLED_ERROR,
  IPC_CHANNELS,
  type AddContactResult,
  type ImportResult,
  type LocalChangesChoice,
  type SaveResult,
  type SetupMode,
} from '../shared/ipc';
import type { Contact } from '../shared/contact';
import type { Settings } from '../shared/settings';
import type { AppContext } from './app-context';
import type { ContactWindow } from './contact-window';
import type { DuplicatesWindow } from './duplicates-window';
import type { HotkeyService } from './hotkey-service';
import type { SettingsStore } from './settings-store';
import type { PopupWindow } from './popup-window';
import type { SetupWindow } from './setup-window';

export interface IpcDeps {
  context: AppContext;
  popup: PopupWindow;
  setup: SetupWindow;
  contactForm: ContactWindow;
  duplicates: DuplicatesWindow;
  onHotkeyPressed: () => void;
  notify: (title: string, body: string) => void;
}

/**
 * Применяет новые настройки: хоткей переключается первым (проба уже прошла
 * через tryHotkey на стороне рендерера, но переключение может отличаться от
 * пробы), а запись на диск — вторым и под try/catch. Если диск отказывает
 * после того, как хоткей уже переключён живьём, живая комбинация откатывается
 * на прежнюю — иначе она разошлась бы с тем, что лежит в settings.json, и на
 * следующем перезапуске молча вернулась бы к старой без объяснений.
 */
export function applySettings(
  hotkeys: Pick<HotkeyService, 'apply' | 'release' | 'current'>,
  store: Pick<SettingsStore, 'save'>,
  settings: Settings,
  onHotkeyPressed: () => void
): SaveResult {
  const previousHotkey = hotkeys.current;

  if (!hotkeys.apply(settings.hotkey, onHotkeyPressed)) {
    return { ok: false, error: `Не удалось назначить комбинацию ${settings.hotkey}` };
  }

  try {
    store.save(settings);
  } catch (error) {
    if (previousHotkey === null) {
      hotkeys.release();
    } else {
      hotkeys.apply(previousHotkey, onHotkeyPressed);
    }
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  return { ok: true };
}

/**
 * Открывает окно возможных дублей, если импорт вообще их нашёл. Общая для
 * обоих путей, которыми запускается импорт, — через окно настроек (IPC ниже)
 * и через «Переимпортировать» в меню трея (main.ts): дубли должны показываться
 * одинаково независимо от того, что вызвало импорт.
 */
export function showImportDuplicates(
  result: ImportResult,
  duplicates: Pick<DuplicatesWindow, 'open'>
): void {
  if (result.ok && result.duplicates.length > 0) {
    duplicates.open(result.duplicates);
  }
}

/** Окно, которое hide() закрывает целиком, а не просто скрывает. */
type Closable = Pick<SetupWindow, 'browserWindow' | 'close'>;

/**
 * hide — единственный IPC-канал с несколькими возможными отправителями (панель
 * поиска, окно настроек, окно нового контакта), различаемыми по
 * BrowserWindow.fromWebContents. После успешного saveSettings main уже
 * закрывает окно настроек сам (см. saveSettings выше); к моменту, когда
 * рендерер того же окна успевает отправить свой собственный hide(),
 * fromWebContents(event.sender) на уже уничтоженном webContents возвращает
 * null — раньше это молча трактовалось как «отправитель не popup, значит
 * settings» и закрывало окно настроек для ЛЮБОГО нераспознанного отправителя.
 * Правильный ответ на «не знаю, кто это» — ничего не делать, а не наугад
 * закрывать чужое окно.
 */
export function handleHide(
  senderWindow: BrowserWindow | null,
  popup: Pick<PopupWindow, 'browserWindow' | 'hide'>,
  closables: Closable[]
): void {
  if (senderWindow === popup.browserWindow) {
    popup.hide();
    return;
  }
  // Уже закрытое окно даёт browserWindow === null; сравнение с null-отправителем
  // совпало бы на нём ложно, поэтому такой отправитель отсеивается заранее.
  if (senderWindow === null) {
    return;
  }
  for (const closable of closables) {
    if (senderWindow === closable.browserWindow) {
      closable.close();
      return;
    }
  }
  // Иначе — нераспознанный отправитель: игнорируем.
}

/** Порядок кнопок диалога фиксирован: Сохранить, Сбросить, Отмена. */
export function localChangesChoiceFromResponse(response: number): LocalChangesChoice {
  if (response === 0) {
    return 'keep';
  }
  return response === 1 ? 'reset' : 'cancel';
}

/**
 * Спрашивает, что делать с ручными правками при импорте. Без окна-владельца
 * (импорт из трея) диалог всё равно показывается — модальность здесь не
 * обязательна, а молча стереть правки нельзя.
 */
export async function askAboutLocalChanges(
  owner: BrowserWindow | null,
  count: number
): Promise<LocalChangesChoice> {
  const options: MessageBoxOptions = {
    type: 'question',
    title: 'Адресная книга',
    message: 'В книге есть ручные изменения',
    detail:
      `Изменено или удалено контактов: ${count}. Сохранить эти изменения после импорта?\n\n` +
      'Если сохранить, ваши правки останутся поверх новых данных из файла, а удалённые ' +
      'контакты — скрытыми.',
    buttons: ['Сохранить изменения', 'Сбросить', 'Отмена'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  };

  const result = owner
    ? await dialog.showMessageBox(owner, options)
    : await dialog.showMessageBox(options);
  return localChangesChoiceFromResponse(result.response);
}

/**
 * Общий путь импорта для панели настроек и трея: если в книге есть правки,
 * сначала спрашиваем, сохранять ли их, и только потом трогаем кэш. Отмена
 * оставляет и книгу, и правки ровно как были.
 */
export async function importWithLocalChangesChoice(
  context: Pick<AppContext, 'hasLocalChanges' | 'localChangesCount' | 'runImport'>,
  sourcePath: string,
  owner: BrowserWindow | null
): Promise<ImportResult> {
  let keepLocalChanges = true;
  if (context.hasLocalChanges) {
    const choice = await askAboutLocalChanges(owner, context.localChangesCount);
    if (choice === 'cancel') {
      return { ok: false, error: IMPORT_CANCELLED_ERROR };
    }
    keepLocalChanges = choice === 'keep';
  }
  return context.runImport(sourcePath, { keepLocalChanges });
}

export function registerIpcHandlers(deps: IpcDeps): void {
  const { context, popup, setup, contactForm, duplicates } = deps;

  ipcMain.handle(IPC_CHANNELS.getContacts, () => context.contacts);

  ipcMain.handle(IPC_CHANNELS.getSettings, () => context.settings.load());

  // Режим спрашивается у самого окна, а не у отдельной переменной в bootstrap:
  // SetupWindow отказывается менять режим на уже открытом окне, и вторая копия
  // этого состояния разошлась бы с тем, что показано на странице.
  ipcMain.handle(IPC_CHANNELS.getSetupMode, () => setup.currentMode);

  ipcMain.handle(IPC_CHANNELS.saveSettings, (_event, settings: Settings): SaveResult => {
    const result = applySettings(context.hotkeys, context.settings, settings, deps.onHotkeyPressed);
    if (result.ok) {
      deps.notify('Адресная книга', `Поиск открывается по ${settings.hotkey}`);
      setup.close();
    }
    return result;
  });

  ipcMain.handle(IPC_CHANNELS.updateContact, (_event, contact: Contact): SaveResult =>
    context.updateContact(contact)
  );

  ipcMain.handle(IPC_CHANNELS.deleteContact, (_event, id: string): SaveResult =>
    context.deleteContact(id)
  );

  ipcMain.handle(IPC_CHANNELS.tryHotkey, (_event, accelerator: string) =>
    context.hotkeys.test(accelerator)
  );

  ipcMain.handle(IPC_CHANNELS.pickSourceFile, async (event): Promise<ImportResult> => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner) {
      // Окно-инициатор уже закрыто: результат всё равно некому показать, а
      // немодальный диалог нарушил бы требование модальности.
      return { ok: false, error: 'Окно закрылось во время выбора файла' };
    }

    const result = await dialog.showOpenDialog(owner, {
      properties: ['openFile'],
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, error: 'Выбор файла отменён' };
    }
    const importResult = await importWithLocalChangesChoice(context, result.filePaths[0], owner);
    showImportDuplicates(importResult, duplicates);
    return importResult;
  });

  ipcMain.handle(IPC_CHANNELS.reimport, async (event): Promise<ImportResult> => {
    const { sourcePath } = context.settings.load();
    if (sourcePath.length === 0) {
      return { ok: false, error: 'Файл-источник ещё не выбран' };
    }
    const importResult = await importWithLocalChangesChoice(
      context,
      sourcePath,
      BrowserWindow.fromWebContents(event.sender)
    );
    showImportDuplicates(importResult, duplicates);
    return importResult;
  });

  ipcMain.on(IPC_CHANNELS.openContactForm, (_event, fullName: unknown) => {
    // Панель поиска передаёт свой текущий запрос: чаще всего контакт заводят
    // ровно после того, как его не нашли, и набранное имя не должно пропасть.
    contactForm.open(typeof fullName === 'string' ? fullName : '');
  });

  ipcMain.handle(IPC_CHANNELS.getContactFormName, () => contactForm.initialName);

  ipcMain.handle(IPC_CHANNELS.addContact, (_event, draft: unknown): AddContactResult => {
    const result = context.addContact(draft);
    if (result.ok) {
      // Окно формы закрывает main — тот же единственный владелец закрытия, что
      // и у окна настроек после saveSettings.
      contactForm.close();
      deps.notify('Адресная книга', `Контакт добавлен: ${result.contact.fullName}`);
    }
    return result;
  });

  ipcMain.handle(IPC_CHANNELS.getImportDuplicates, () => duplicates.currentPairs);

  ipcMain.on(IPC_CHANNELS.hide, (event) => {
    handleHide(BrowserWindow.fromWebContents(event.sender), popup, [setup, contactForm, duplicates]);
  });

  context.onContactsChanged((contacts) => {
    popup.browserWindow.webContents.send(IPC_CHANNELS.contactsChanged, contacts);
  });
}

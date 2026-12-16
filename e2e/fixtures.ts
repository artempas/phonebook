import {
  test as base,
  expect,
  _electron as electron,
  type ElectronApplication,
} from '@playwright/test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { buildXlsx } from '../src/main/testing/xlsx-fixture';

export interface LaunchedApp {
  app: ElectronApplication;
  userDataDir: string;
}

export type LaunchOptions = {
  seedCache: boolean;
  /** Подложить настоящий .xlsx и указать на него sourcePath в настройках. */
  seedSourceXlsx?: boolean;
  /** Добавить в кэш ручную правку и удаление — для сценариев реимпорта. */
  seedLocalChanges?: boolean;
};

async function launch(options: LaunchOptions): Promise<LaunchedApp> {
  const userDataDir = mkdtempSync(join(tmpdir(), 'phonebook-e2e-'));

  const sourcePath = options.seedSourceXlsx
    ? join(userDataDir, 'source.xlsx')
    : 'C:\\seed.xlsx';

  if (options.seedSourceXlsx) {
    writeFileSync(
      sourcePath,
      buildXlsx([
        {
          name: 'Контакты',
          rows: [
            ['Ф.И.О.', 'Должность', 'Внутренний'],
            ['Иванов Иван', 'Бухгалтер', '12-46'],
            ['Петров Пётр', 'Инженер', '12-47'],
          ],
        },
      ])
    );
  }

  if (options.seedCache) {
    mkdirSync(userDataDir, { recursive: true });
    const contacts = [
      {
        id: '1',
        fullName: 'Иванов Иван',
        position: 'Бухгалтер',
        division: 'Административная дирекция',
        department: 'Бухгалтерия',
        phones: [{ label: 'Внутренний', number: '12-46' }],
      },
      {
        id: '2',
        fullName: 'Королёв Пётр',
        position: 'Инженер',
        division: 'Дирекция по разработке',
        department: 'Отдел бэкенда',
        phones: [{ label: 'Мобильный', number: '+7 900 765-43-21' }],
      },
      {
        id: '3',
        fullName: 'Сидоров Алексей',
        position: 'Аналитик',
        division: 'Дирекция по продажам',
        department: 'Отдел продаж',
        phones: [],
      },
    ];
    writeFileSync(
      join(userDataDir, 'contacts.json'),
      JSON.stringify({
        schemaVersion: 2,
        importedAt: new Date().toISOString(),
        sourcePath,
        contacts,
        overrides: options.seedLocalChanges
          ? [{ ...contacts[0], position: 'Главный бухгалтер' }]
          : [],
        deletedIds: options.seedLocalChanges ? ['3'] : [],
      }),
      'utf-8'
    );
    writeFileSync(
      join(userDataDir, 'settings.json'),
      JSON.stringify({ hotkey: 'Ctrl+Shift+F12', autostart: false, sourcePath }),
      'utf-8'
    );
  }

  const app = await electron.launch({
    args: ['.', `--user-data-dir=${userDataDir}`],
    env: { ...process.env, PHONEBOOK_E2E: '1' },
  });

  return { app, userDataDir };
}

async function closeAppSafely(app: ElectronApplication): Promise<void> {
  try {
    await app.close();
  } catch {
    // Тест мог уже упасть на середине сценария (или сам процесс — уйти сам,
    // например через нажатие Escape в проверяемом коде): важно, чтобы
    // неудачное закрытие здесь не превращало один сбой теста в два
    // непонятных, а тихо завершало уборку.
  }
}

function removeDirSafely(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true });
    return;
  } catch (firstError) {
    // На Windows Electron может на короткое время удерживать хендл на файлах
    // внутри userData сразу после close() (антивирус/индексатор тоже сканирует
    // свежесозданные файлы) — одной повторной попытки почти всегда достаточно.
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch (secondError) {
      // Если не получилось и со второй попытки — не проглатываем: это будет
      // видно в выводе, а не спрятано внутри "прошедшего" теста.
      console.warn(
        `e2e: failed to remove temp userData dir ${dir} after retry:`,
        firstError,
        secondError
      );
    }
  }
}

interface Fixtures {
  launchApp: (options: LaunchOptions) => Promise<LaunchedApp>;
}

// launchApp — фикстура, а не голая функция: она обязана закрыть каждое
// запущенное приложение и удалить его временный userData-каталог, даже если
// тест упал на середине сценария. Тело теста не обязано помнить об уборке
// (никаких try/finally или app.close() в конце) — Playwright гарантированно
// выполняет код после await use(...) независимо от исхода теста.
export const test = base.extend<Fixtures>({
  launchApp: async ({}, use) => {
    const launched: LaunchedApp[] = [];

    await use(async (options) => {
      const result = await launch(options);
      launched.push(result);
      return result;
    });

    for (const { app, userDataDir } of launched) {
      await closeAppSafely(app);
      removeDirSafely(userDataDir);
    }
  },
});

export { expect };

export async function showPopup(app: ElectronApplication): Promise<void> {
  await app.evaluate(() => {
    (globalThis as Record<string, any>).__phonebookTest.showPopup();
  });
}

// Пушит контакты напрямую через тестовый крючок __phonebookTest.pushContacts
// (main.ts, доступен только под PHONEBOOK_E2E), в обход настоящего
// Excel-импорта — тем же каналом contactsChanged, что уходит после реального
// реимпорта. Используется для проверки того, что ContactStore и
// SearchPanelComponent.rerunQuery(true) сохраняют фокус по id контакта.
export async function pushContacts(app: ElectronApplication, contacts: unknown[]): Promise<void> {
  await app.evaluate((_electron, pushedContacts) => {
    (globalThis as Record<string, any>).__phonebookTest.pushContacts(pushedContacts);
  }, contacts);
}

// Прогоняет контакты через настоящий AppContext.runImport() (кэш, дубли,
// уведомление подписчиков — всё как при реальном реимпорте), но в обход
// разбора настоящего .xlsx через __phonebookTest.runImport (main.ts, доступен
// только под PHONEBOOK_E2E). Используется там, где важно именно поведение
// вокруг импорта — например, окно возможных дублей, — а не сам парсинг Excel.
export async function runImport(app: ElectronApplication, contacts: unknown[]): Promise<unknown> {
  return app.evaluate((_electron, importedContacts) => {
    return (globalThis as Record<string, any>).__phonebookTest.runImport(importedContacts);
  }, contacts);
}

// Т.к. окно панели поиска создаётся заранее и скрытым (main.ts, Task 8),
// оно всегда становится первым Page в приложении — даже когда пользователь
// в этот момент видит окно первого запуска / настроек, которое создаётся
// позже. app.firstWindow() поэтому не годится, когда нужно именно видимое
// пользователю окно: приходится опрашивать все окна приложения и находить то,
// что содержит нужный data-testid.
export async function windowByTestId(
  app: ElectronApplication,
  testId: string,
  timeoutMs = 10_000
) {
  await app.firstWindow();
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    for (const window of app.windows()) {
      if (window.isClosed()) continue;
      const count = await window.getByTestId(testId).count().catch(() => 0);
      if (count > 0) return window;
    }
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for a window with data-testid="${testId}"`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

// document.visibilityState renderer'а не отражает состояние show:false /
// hide() у BrowserWindow в этой сборке Electron — оно остаётся 'visible'
// независимо от реального состояния окна (проверено и через executeJavaScript
// из main-процесса, и через Playwright, вне зависимости от того, кто
// вычисляет выражение). Единственный достоверный сигнал — сам BrowserWindow,
// поэтому видимость проверяется через app.evaluate() в main-процессе.
export async function anyWindowVisible(app: ElectronApplication): Promise<boolean> {
  // Гонка: сразу после electron.launch() bootstrap() внутри main-процесса мог
  // ещё не выполниться, и BrowserWindow.getAllWindows() вернул бы пустой
  // список — что неотличимо от "окна скрыты" и делает проверку бесполезной.
  // firstWindow() ждёт появления хотя бы одной страницы, а popup создаётся
  // (и, будь он сейчас видим, уже был бы показан) синхронно в том же тике
  // bootstrap(), так что к этому моменту состояние окна уже установлено.
  await app.firstWindow();
  return app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().some((window) => window.isVisible())
  );
}

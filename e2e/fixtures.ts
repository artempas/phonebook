import { _electron as electron, type ElectronApplication } from '@playwright/test';
import { mkdtempSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

export interface LaunchedApp {
  app: ElectronApplication;
  userDataDir: string;
}

export async function launchApp(options: { seedCache: boolean }): Promise<LaunchedApp> {
  const userDataDir = mkdtempSync(join(tmpdir(), 'phonebook-e2e-'));

  if (options.seedCache) {
    mkdirSync(userDataDir, { recursive: true });
    writeFileSync(
      join(userDataDir, 'contacts.json'),
      JSON.stringify({
        schemaVersion: 1,
        importedAt: new Date().toISOString(),
        sourcePath: 'C:\\seed.xlsx',
        contacts: [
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
        ],
      }),
      'utf-8'
    );
    writeFileSync(
      join(userDataDir, 'settings.json'),
      JSON.stringify({ hotkey: 'Ctrl+Shift+F12', autostart: false, sourcePath: 'C:\\seed.xlsx' }),
      'utf-8'
    );
  }

  const app = await electron.launch({
    args: ['.', `--user-data-dir=${userDataDir}`],
    env: { ...process.env, PHONEBOOK_E2E: '1' },
  });

  return { app, userDataDir };
}

export async function showPopup(app: ElectronApplication): Promise<void> {
  await app.evaluate(() => {
    (globalThis as Record<string, any>).__phonebookTest.showPopup();
  });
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

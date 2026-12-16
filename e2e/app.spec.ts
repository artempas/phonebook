import { readFileSync } from 'fs';
import { join } from 'path';
import {
  test,
  expect,
  showPopup,
  pushContacts,
  runImport,
  windowByTestId,
  anyWindowVisible,
} from './fixtures';

test('opens the first-run screen when no cache exists', async ({ launchApp }) => {
  const { app } = await launchApp({ seedCache: false });
  // Не app.firstWindow(): панель поиска (Task 8) создаётся скрытой раньше
  // окна настроек, поэтому "первое" окно в порядке создания — не то, что
  // видит пользователь. windowByTestId ищет окно по содержимому.
  const window = await windowByTestId(app, 'setup-form');
  await expect(window.getByTestId('setup-form')).toBeVisible();
  await expect(window.getByTestId('done')).toBeDisabled();
});

test('shows no visible window on startup when a cache exists', async ({ launchApp }) => {
  const { app } = await launchApp({ seedCache: true });
  // document.visibilityState не отражает состояние скрытого BrowserWindow в
  // этой сборке Electron (см. fixtures.ts), поэтому видимость проверяется
  // через сами BrowserWindow из main-процесса.
  expect(await anyWindowVisible(app)).toBe(false);
});

test('showing the panel focuses the input and selects its text', async ({ launchApp }) => {
  const { app } = await launchApp({ seedCache: true });
  const window = await app.firstWindow();
  await showPopup(app);
  const input = window.getByTestId('search-input');
  await input.fill('иванов');
  await showPopup(app);
  const selected = await window.evaluate(() => {
    const el = document.querySelector('[data-testid="search-input"]') as HTMLInputElement;
    return el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0);
  });
  expect(selected).toBe('иванов');
});

test('typing filters the list and focuses the first result', async ({ launchApp }) => {
  const { app } = await launchApp({ seedCache: true });
  const window = await app.firstWindow();
  await showPopup(app);
  await expect(window.getByTestId('result-row')).toHaveCount(3);
  await window.getByTestId('search-input').fill('королев');
  await expect(window.getByTestId('result-row')).toHaveCount(1);
  await expect(window.locator('[data-testid="highlight"]').first()).toHaveText('Королёв');
  await expect(window.locator('[data-testid="result-row"].focused')).toContainText('Королёв');
});

test('arrow keys move focus and the expanded details follow', async ({ launchApp }) => {
  const { app } = await launchApp({ seedCache: true });
  const window = await app.firstWindow();
  await showPopup(app);
  await expect(window.locator('[data-testid="result-row"].focused')).toContainText('Иванов');
  await window.getByTestId('search-input').press('ArrowDown');
  await expect(window.locator('[data-testid="result-row"].focused')).toContainText('Королёв');
  await expect(window.locator('[data-testid="result-row"].focused [data-testid="row-phones"]')).toContainText(
    '+7 900 765-43-21'
  );
  await window.getByTestId('search-input').press('ArrowUp');
  await expect(window.locator('[data-testid="result-row"].focused')).toContainText('Иванов');
});

test('escape hides the window and the query survives', async ({ launchApp }) => {
  const { app } = await launchApp({ seedCache: true });
  const window = await app.firstWindow();
  await showPopup(app);
  await window.getByTestId('search-input').fill('королев');
  await window.getByTestId('search-input').press('Escape');
  await expect.poll(() => anyWindowVisible(app)).toBe(false);
  await showPopup(app);
  await expect(window.getByTestId('search-input')).toHaveValue('королев');
});

test('a contacts push from main retains focus on the same contact by id, not by position', async ({
  launchApp,
}) => {
  const { app } = await launchApp({ seedCache: true });
  const window = await app.firstWindow();
  await showPopup(app);

  // Empty query sorts alphabetically: Иванов(0), Королёв(1), Сидоров(2).
  await expect(window.locator('[data-testid="result-row"].focused')).toContainText('Иванов');
  await window.getByTestId('search-input').press('ArrowDown');
  await expect(window.locator('[data-testid="result-row"].focused')).toContainText('Королёв');

  // Push a changed contacts list (as a real reimport would) that includes a
  // name sorting BEFORE Королёв alphabetically. If SearchPanelComponent wired
  // this through rerunQuery(false) instead of rerunQuery(true) — i.e. lost
  // retainFocusIndex — focus would silently reset to index 0 (now Абрамов)
  // instead of following Королёв to its new index 2.
  await pushContacts(app, [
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
    {
      id: '4',
      fullName: 'Абрамов Андрей',
      position: 'Курьер',
      division: 'Административная дирекция',
      department: 'Хозяйственный отдел',
      phones: [],
    },
  ]);

  await expect(window.getByTestId('result-row')).toHaveCount(4);
  await expect(window.locator('[data-testid="result-row"].focused')).toContainText('Королёв');
});

test('the first arrow press after showing clears the selection instead of the query', async ({
  launchApp,
}) => {
  const { app } = await launchApp({ seedCache: true });
  const window = await app.firstWindow();
  await showPopup(app);
  await window.getByTestId('search-input').fill('и');
  await showPopup(app);
  await window.getByTestId('search-input').press('ArrowDown');
  // Playwright's .press() only accepts named keys (ArrowDown, Shift+a, …);
  // it doesn't recognize Cyrillic characters as key names. Typing text
  // (including non-Latin scripts) goes through .pressSequentially() instead.
  await window.getByTestId('search-input').pressSequentially('в');
  await expect(window.getByTestId('search-input')).toHaveValue('ив');
});

test('the palette variables are defined and the dark branch differs', async ({ launchApp }) => {
  const { app } = await launchApp({ seedCache: true });
  // Deviation from the task brief: the brief's snippet called showPopup(app)
  // immediately after launchApp(), but __phonebookTest (main.ts) is only
  // assigned deep inside app.whenReady().then(...), after popup/setup window
  // creation, tray, IPC handlers and hotkey registration — launchApp()
  // resolving does not guarantee that has run yet. Every other scenario in
  // this file awaits app.firstWindow() (which transitively waits for that
  // bootstrap) before calling showPopup; without it this test fails
  // deterministically with "Cannot read properties of undefined (reading
  // 'showPopup')". Matching the established pattern here.
  await app.firstWindow();
  await showPopup(app);
  const window = await windowByTestId(app, 'search-input');

  const readVars = () => {
    const style = getComputedStyle(document.documentElement);
    return {
      bg: style.getPropertyValue('--bg').trim(),
      text: style.getPropertyValue('--text').trim(),
    };
  };

  await window.emulateMedia({ colorScheme: 'light' });
  const light = await window.evaluate(readVars);
  await window.emulateMedia({ colorScheme: 'dark' });
  const dark = await window.evaluate(readVars);

  expect(light.bg).toBe('#fbfbfa');
  expect(dark.bg).toBe('#1c1c1f');
  expect(light.text).not.toBe(dark.text);
});

test('Ctrl+N opens the contact form even when a non-Latin keyboard layout is active', async ({
  launchApp,
}) => {
  const { app } = await launchApp({ seedCache: true });
  const panel = await app.firstWindow();
  await showPopup(app);
  await panel.getByTestId('search-input').fill('Новый Человек');

  // Физическая клавиша N с русской раскладкой печатает 'т', а не 'n' — event.key
  // отражает именно это. Диспатчим событие вручную с тем набором полей, что
  // реально пришёл бы от такой раскладки (code остаётся физическим — 'KeyN' —
  // независимо от раскладки), чтобы поймать регресс на event.key вместо
  // event.code (см. onKeyDown в search-panel.component.ts).
  await panel.getByTestId('search-input').evaluate((input) => {
    input.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyN', key: 'т', ctrlKey: true, bubbles: true, cancelable: true })
    );
  });

  const form = await windowByTestId(app, 'contact-form');
  await expect(form.getByTestId('contact-full-name')).toHaveValue('Новый Человек');
});

test('a contact created by hand carries the typed query, suggests existing units and lands in the search', async ({
  launchApp,
}) => {
  const { app } = await launchApp({ seedCache: true });
  const panel = await app.firstWindow();
  await showPopup(app);

  // Человека в книге нет — заводим его прямо из панели: набранный запрос
  // должен доехать до поля Ф.И.О.
  await panel.getByTestId('search-input').fill('Абрамов Андрей');
  await expect(panel.getByTestId('empty-state')).toBeVisible();
  await panel.getByTestId('create-contact').click();

  const form = await windowByTestId(app, 'contact-form');
  await expect(form.getByTestId('contact-full-name')).toHaveValue('Абрамов Андрей');
  await expect(form.getByTestId('contact-save')).toBeEnabled();
  // Никого с похожим именем в книге ещё нет — предупреждения о дубле быть не
  // должно.
  await expect(form.getByTestId('contact-name-matches')).toHaveCount(0);

  // Похожее ФИО (тот же алгоритм, что у поиска) должно показать уже
  // существующий контакт — не блокируя сохранение, а просто предупреждая.
  await form.getByTestId('contact-full-name').fill('иванов ив');
  await expect(form.getByTestId('contact-name-matches')).toContainText('Иванов Иван');
  await expect(form.getByTestId('contact-save')).toBeEnabled();
  await form.getByTestId('contact-full-name').fill('Абрамов Андрей');
  await expect(form.getByTestId('contact-name-matches')).toHaveCount(0);

  // Подразделение — из уже существующих: список открывается по фокусу и
  // фильтруется набранным текстом.
  const division = form.getByTestId('contact-division');
  await division.click();
  await expect(form.getByTestId('contact-division-options')).toContainText('Дирекция по разработке');
  await division.pressSequentially('админ');
  await form.locator('[data-testid="contact-division-options"] .option').first().click();
  await expect(division).toHaveValue('Административная дирекция');

  // Отдел — наоборот, новый: список подсказок не должен мешать вписать своё.
  await form.getByTestId('contact-department').pressSequentially('Отдел кадров');

  await form.getByTestId('contact-phone-label-0').pressSequentially('Внутренний');
  await form.getByTestId('contact-phone-number-0').fill('99-99');
  await form.getByTestId('contact-save').click();

  // Окно формы закрывает main после успешного сохранения.
  await expect.poll(() => form.isClosed()).toBe(true);

  await showPopup(app);
  await panel.getByTestId('search-input').fill('абрамов');
  await expect(panel.getByTestId('result-row')).toHaveCount(1);
  const row = panel.locator('[data-testid="result-row"].focused');
  await expect(row).toContainText('Абрамов Андрей');
  await expect(row).toContainText('Административная дирекция');
  await expect(row).toContainText('Отдел кадров');
  await expect(row.getByTestId('row-phones')).toContainText('99-99');
});

test('a reimport bringing in a name that matches a manual contact opens the duplicates window', async ({
  launchApp,
}) => {
  const { app } = await launchApp({ seedCache: true });
  const panel = await app.firstWindow();
  await showPopup(app);

  // Заводим контакт вручную...
  await panel.getByTestId('search-input').fill('Абрамов Андрей');
  await panel.getByTestId('create-contact').click();
  const form = await windowByTestId(app, 'contact-form');
  await form.getByTestId('contact-save').click();
  await expect.poll(() => form.isClosed()).toBe(true);

  // ...а затем «переимпортируем» книгу, где под тем же именем — уже другая
  // должность: реальный человек мог тем временем обнаружиться и в файле.
  await runImport(app, [
    {
      id: 'new-1',
      fullName: 'Сидоров Алексей',
      position: 'Аналитик',
      division: 'Дирекция по продажам',
      department: 'Отдел продаж',
      phones: [],
    },
    {
      id: 'new-2',
      fullName: 'абрамов  андрей',
      position: 'Инженер',
      division: 'Дирекция по разработке',
      department: 'Отдел бэкенда',
      phones: [{ label: 'Внутренний', number: '55-55' }],
    },
  ]);

  const duplicatesWindow = await windowByTestId(app, 'duplicates-close');
  await expect(duplicatesWindow.locator('.pair')).toHaveCount(1);
  await expect(duplicatesWindow.locator('.pair')).toContainText('Абрамов Андрей');
  await expect(duplicatesWindow.locator('.pair')).toContainText('Инженер');
  await expect(duplicatesWindow.locator('.pair')).toContainText('55-55');

  await duplicatesWindow.getByTestId('duplicates-close').click();
  await expect.poll(() => duplicatesWindow.isClosed()).toBe(true);

  // Обе записи остаются в книге: приложение только показывает возможный
  // дубль, но ничего не решает и не удаляет само.
  await showPopup(app);
  await panel.getByTestId('search-input').fill('абрамов');
  await expect(panel.getByTestId('result-row')).toHaveCount(2);
});

test('collapsed rows show the internal number and the focused row does not', async ({
  launchApp,
}) => {
  const { app } = await launchApp({ seedCache: true });
  await app.firstWindow();
  await showPopup(app);
  const window = await windowByTestId(app, 'search-input');

  const focused = window.locator('[data-testid="result-row"].focused');
  await expect(focused.locator('[data-testid="row-number"]')).toHaveCount(0);
  await expect(focused.locator('[data-testid="row-phones"]')).toBeVisible();

  const collapsed = window.locator('[data-testid="result-row"]:not(.focused)').first();
  await expect(collapsed.locator('[data-testid="row-number"]')).toBeVisible();
});

test('enter opens the editor and saving persists the edit as an overlay', async ({ launchApp }) => {
  const { app, userDataDir } = await launchApp({ seedCache: true });
  await app.firstWindow();
  await showPopup(app);
  const window = await windowByTestId(app, 'search-input');

  await window.getByTestId('search-input').fill('королев');
  await expect(window.getByTestId('result-row')).toHaveCount(1);
  await window.getByTestId('search-input').press('Enter');

  const editor = window.getByTestId('contact-editor');
  await expect(editor).toBeVisible();
  await expect(window.getByTestId('edit-full-name')).toBeFocused();
  await window.getByTestId('edit-full-name').fill('Королёв Пётр Сергеевич');
  await window.getByTestId('edit-position').fill('Ведущий инженер');
  await window.getByTestId('edit-phone-add').click();
  await window.getByTestId('edit-phone-number').nth(0).fill('+7 900 111-22-33');
  await window.getByTestId('edit-phone-number').nth(1).fill('12-47');
  await window.getByTestId('edit-save').click();

  await expect(editor).toHaveCount(0);
  await expect(window.getByTestId('search-input')).toBeFocused();
  const focused = window.locator('[data-testid="result-row"].focused');
  await expect(focused).toContainText('Королёв Пётр Сергеевич');
  await expect(focused.locator('[data-testid="row-phones"]')).toContainText('+7 900 111-22-33');
  await expect(focused.locator('[data-testid="row-phones"]')).toContainText('12-47');

  const cached = JSON.parse(readFileSync(join(userDataDir, 'contacts.json'), 'utf-8'));
  expect(cached.overrides).toHaveLength(1);
  expect(cached.overrides[0].fullName).toBe('Королёв Пётр Сергеевич');
  expect(cached.overrides[0].phones).toEqual([
    { label: 'Мобильный', number: '+7 900 111-22-33' },
    { label: '', number: '12-47' },
  ]);
  // Снимок импорта при правке не переписывается — иначе при реимпорте
  // нечего было бы «сбрасывать».
  expect(cached.contacts.find((contact: { id: string }) => contact.id === '2').fullName).toBe(
    'Королёв Пётр'
  );
});

test('cancelling the editor leaves the contact unchanged', async ({ launchApp }) => {
  const { app } = await launchApp({ seedCache: true });
  await app.firstWindow();
  await showPopup(app);
  const window = await windowByTestId(app, 'search-input');

  await window.getByTestId('search-input').fill('королев');
  await window.getByTestId('search-input').press('Enter');
  await window.getByTestId('edit-full-name').fill('Другое Имя');
  // Escape в форме закрывает только её, панель остаётся на экране.
  await window.getByTestId('edit-full-name').press('Escape');

  await expect(window.getByTestId('contact-editor')).toHaveCount(0);
  await expect(window.getByTestId('search-input')).toBeFocused();
  await expect(anyWindowVisible(app)).resolves.toBe(true);

  // Кнопка «Отмена» делает то же самое.
  await window.getByTestId('search-input').press('Enter');
  await window.getByTestId('edit-cancel').click();
  await expect(window.getByTestId('contact-editor')).toHaveCount(0);
  await expect(window.locator('[data-testid="result-row"].focused')).toContainText('Королёв Пётр');
});

test('contact actions are hidden behind a three-dot menu', async ({ launchApp }) => {
  const { app } = await launchApp({ seedCache: true });
  await app.firstWindow();
  await showPopup(app);
  const window = await windowByTestId(app, 'search-input');

  await window.getByTestId('search-input').fill('королев');
  await expect(window.getByTestId('result-row')).toHaveCount(1);

  // Действий в самой строке нет: только «⋯» в её правом верхнем углу.
  await expect(window.getByTestId('edit-contact')).toHaveCount(0);
  await expect(window.getByTestId('delete-contact')).toHaveCount(0);

  await window.getByTestId('contact-menu').click();
  const menu = window.getByTestId('contact-menu-list');
  await expect(menu).toBeVisible();
  await expect(window.getByTestId('edit-contact')).toHaveText('Изменить');
  await expect(window.getByTestId('delete-contact')).toHaveText('Удалить');
  // Фокус сразу в меню — стрелки и Enter работают без мыши.
  await expect(window.getByTestId('edit-contact')).toBeFocused();

  // Escape убирает только меню, панель остаётся на экране.
  await window.getByTestId('edit-contact').press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(window.getByTestId('search-input')).toBeFocused();
  await expect(anyWindowVisible(app)).resolves.toBe(true);

  // Клик мимо меню тоже его закрывает.
  await window.getByTestId('contact-menu').click();
  await expect(menu).toBeVisible();
  await window.getByTestId('search-input').click();
  await expect(menu).toHaveCount(0);
});

test('deleting a contact asks for confirmation and records the deletion', async ({ launchApp }) => {
  const { app, userDataDir } = await launchApp({ seedCache: true });
  await app.firstWindow();
  await showPopup(app);
  const window = await windowByTestId(app, 'search-input');

  await window.getByTestId('search-input').fill('сидоров');
  await expect(window.getByTestId('result-row')).toHaveCount(1);

  await window.getByTestId('contact-menu').click();
  await window.getByTestId('delete-contact').click();
  await expect(window.getByTestId('delete-confirm-row')).toBeVisible();
  await expect(window.getByTestId('delete-confirm')).toBeFocused();
  await window.getByTestId('delete-confirm').click();

  await expect(window.getByTestId('result-row')).toHaveCount(0);
  await expect(window.getByTestId('empty-state')).toBeVisible();

  const cached = JSON.parse(readFileSync(join(userDataDir, 'contacts.json'), 'utf-8'));
  expect(cached.deletedIds).toEqual(['3']);
  expect(cached.contacts.map((contact: { id: string }) => contact.id)).toEqual(['1', '2', '3']);
});

test('reimport asks about local changes and can cancel or reset them', async ({ launchApp }) => {
  const { app, userDataDir } = await launchApp({
    seedCache: true,
    seedSourceXlsx: true,
    seedLocalChanges: true,
  });
  await app.firstWindow();
  const window = await windowByTestId(app, 'search-input');

  // Подменяем нативный диалог в main: Playwright не умеет нажимать его кнопки,
  // а проверить надо именно развилку «сохранить/сбросить/отмена».
  await app.evaluate(({ dialog }) => {
    (globalThis as Record<string, unknown>).__askedMessage = '';
    (dialog as any).showMessageBox = async (...args: any[]) => {
      const options = args[args.length - 1];
      (globalThis as Record<string, unknown>).__askedMessage = options?.message ?? '';
      // Отмена: ни книга, ни правки не должны измениться.
      return { response: 2, checkboxChecked: false };
    };
  });

  const cancelled = await window.evaluate(() => (window as any).phonebook.reimport());
  expect(cancelled).toEqual({ ok: false, error: 'Импорт отменён' });
  expect(await app.evaluate(() => (globalThis as Record<string, unknown>).__askedMessage)).toBe(
    'В книге есть ручные изменения'
  );

  const afterCancel = JSON.parse(readFileSync(join(userDataDir, 'contacts.json'), 'utf-8'));
  expect(afterCancel.overrides).toHaveLength(1);
  expect(afterCancel.deletedIds).toEqual(['3']);

  // Сброс: импорт заменяет книгу и выбрасывает наложенный слой правок.
  await app.evaluate(({ dialog }) => {
    (dialog as any).showMessageBox = async () => ({ response: 1, checkboxChecked: false });
  });

  const reset = await window.evaluate(() => (window as any).phonebook.reimport());
  expect(reset.ok).toBe(true);

  const afterReset = JSON.parse(readFileSync(join(userDataDir, 'contacts.json'), 'utf-8'));
  expect(afterReset.overrides).toEqual([]);
  expect(afterReset.deletedIds).toEqual([]);
  expect(afterReset.contacts.map((contact: { fullName: string }) => contact.fullName)).toEqual([
    'Иванов Иван',
    'Петров Пётр',
  ]);
});

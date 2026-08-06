import { test, expect } from '@playwright/test';
import { launchApp, showPopup, windowByTestId, anyWindowVisible } from './fixtures';

test('opens the first-run screen when no cache exists', async () => {
  const { app } = await launchApp({ seedCache: false });
  // Не app.firstWindow(): панель поиска (Task 8) создаётся скрытой раньше
  // окна настроек, поэтому "первое" окно в порядке создания — не то, что
  // видит пользователь. windowByTestId ищет окно по содержимому.
  const window = await windowByTestId(app, 'setup-form');
  await expect(window.getByTestId('setup-form')).toBeVisible();
  await expect(window.getByTestId('done')).toBeDisabled();
  await app.close();
});

test('shows no visible window on startup when a cache exists', async () => {
  const { app } = await launchApp({ seedCache: true });
  // document.visibilityState не отражает состояние скрытого BrowserWindow в
  // этой сборке Electron (см. fixtures.ts), поэтому видимость проверяется
  // через сами BrowserWindow из main-процесса.
  expect(await anyWindowVisible(app)).toBe(false);
  await app.close();
});

test('showing the panel focuses the input and selects its text', async () => {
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
  await app.close();
});

test('typing filters the list and focuses the first result', async () => {
  const { app } = await launchApp({ seedCache: true });
  const window = await app.firstWindow();
  await showPopup(app);
  await expect(window.getByTestId('result-row')).toHaveCount(3);
  await window.getByTestId('search-input').fill('королев');
  await expect(window.getByTestId('result-row')).toHaveCount(1);
  await expect(window.locator('[data-testid="highlight"]').first()).toHaveText('Королёв');
  await expect(window.locator('[data-testid="result-row"].focused')).toContainText('Королёв');
  await app.close();
});

test('arrow keys move focus and the expanded details follow', async () => {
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
  await app.close();
});

test('escape hides the window and the query survives', async () => {
  const { app } = await launchApp({ seedCache: true });
  const window = await app.firstWindow();
  await showPopup(app);
  await window.getByTestId('search-input').fill('королев');
  await window.getByTestId('search-input').press('Escape');
  await expect.poll(() => anyWindowVisible(app)).toBe(false);
  await showPopup(app);
  await expect(window.getByTestId('search-input')).toHaveValue('королев');
  await app.close();
});

test('the first arrow press after showing clears the selection instead of the query', async () => {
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
  await app.close();
});

import { test, expect, _electron as electron } from '@playwright/test';

test('app launches and renders the search panel', async () => {
  const app = await electron.launch({ args: ['.'] });
  const window = await app.firstWindow();
  await expect(window.getByTestId('search-input')).toBeVisible();
  await app.close();
});

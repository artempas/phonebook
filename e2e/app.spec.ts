import { test, expect, _electron as electron } from '@playwright/test';

test('app launches and renders the Angular root', async () => {
  const app = await electron.launch({ args: ['.'] });
  const window = await app.firstWindow();
  await expect(window.getByTestId('app-shell')).toHaveText('Адресная книга');
  await app.close();
});

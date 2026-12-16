/**
 * Снимает скриншоты интерфейса для README.
 *
 * Запуск: node scripts/capture-screenshots.mjs
 *
 * Скрипт не запускает Electron: он поднимает локальный статический сервер над
 * собранным renderer'ом (dist/renderer/browser) и подменяет мост
 * window.phonebook заглушкой с демонстрационными контактами. Так скриншоты
 * можно пересобрать на любой машине с Playwright и Edge/Chrome, не трогая
 * настоящие данные приложения.
 *
 * Пишет PNG в docs/images с двукратным разрешением.
 */
import { chromium } from '@playwright/test';
import { createServer } from 'http';
import { readFile, mkdir } from 'fs/promises';
import { extname, join, resolve } from 'path';

const ROOT = resolve(import.meta.dirname, '..');
const WEB_ROOT = join(ROOT, 'dist', 'renderer', 'browser');
const OUT = join(ROOT, 'docs', 'images');

const CONTACTS = [
  {
    id: 'c1',
    fullName: 'Иванов Иван Сергеевич',
    position: 'Главный бухгалтер',
    division: 'Административная дирекция (АБВН)',
    department: 'Бухгалтерия',
    phones: [
      { label: 'Внутренний', number: '12-46' },
      { label: 'Мобильный', number: '+7 900 765-43-21' },
    ],
  },
  {
    id: 'c2',
    fullName: 'Петрова Анна Викторовна',
    position: 'Руководитель отдела кадров',
    division: 'Административная дирекция (АБВН)',
    department: 'Отдел кадров',
    phones: [{ label: 'Внутренний', number: '12-10' }],
  },
  {
    id: 'c3',
    fullName: 'Королёв Пётр Андреевич',
    position: 'Ведущий инженер-программист',
    division: 'Дирекция по разработке (РЗРБ)',
    department: 'Отдел бэкенда',
    phones: [
      { label: 'Внутренний', number: '13-27' },
      { label: 'Мобильный', number: '+7 921 555-01-14' },
    ],
  },
  {
    id: 'c4',
    fullName: 'Сидорова Мария Ильинична',
    position: 'Системный аналитик',
    division: 'Дирекция по разработке (РЗРБ)',
    department: 'Отдел аналитики',
    phones: [{ label: 'Внутренний', number: '13-31' }],
  },
  {
    id: 'c5',
    fullName: 'Смирнов Алексей Николаевич',
    position: 'Менеджер по продажам',
    division: 'Коммерческая дирекция (КМРЦ)',
    department: 'Отдел продаж',
    phones: [
      { label: 'Городской', number: '(495) 120-33-08' },
      { label: 'Мобильный', number: '+7 916 240-77-51' },
    ],
  },
  {
    id: 'c6',
    fullName: 'Кузнецова Ольга Дмитриевна',
    position: 'HR-специалист',
    division: 'Административная дирекция (АБВН)',
    department: 'Отдел кадров',
    phones: [{ label: 'Внутренний', number: '12-11' }],
  },
  {
    id: 'c7',
    fullName: 'Морозов Денис Олегович',
    position: 'Инженер технической поддержки',
    division: 'Дирекция по эксплуатации (ЭКСП)',
    department: 'Служба поддержки',
    phones: [
      { label: 'Внутренний', number: '14-02' },
      { label: 'Городской', number: '(495) 120-33-90' },
    ],
  },
  {
    id: 'c8',
    fullName: 'Волкова Екатерина Павловна',
    position: 'Дизайнер интерфейсов',
    division: 'Дирекция по разработке (РЗРБ)',
    department: 'Отдел проектирования',
    phones: [{ label: 'Внутренний', number: '13-45' }],
  },
  {
    id: 'c9',
    fullName: 'Соколов Артём Владимирович',
    position: 'Юрист',
    division: 'Правовое управление (ЮРД)',
    department: 'Договорной отдел',
    phones: [{ label: 'Внутренний', number: '15-18' }],
  },
  {
    id: 'c10',
    fullName: 'Лебедева Наталья Олеговна',
    position: 'Офис-менеджер',
    division: 'Административная дирекция (АБВН)',
    department: 'Управление делами',
    phones: [{ label: 'Внутренний', number: '12-01' }],
  },
];

const SETTINGS = {
  hotkey: 'Ctrl+Shift+Space',
  autostart: true,
  sourcePath: 'C:\\Контакты\\Адресная книга.xlsx',
};

const DUPLICATES = [
  {
    manual: {
      id: 'm1',
      fullName: 'Смирнов Николай Петрович',
      position: 'Специалист по продажам',
      division: 'Коммерческая дирекция (КМРЦ)',
      department: 'Отдел продаж',
      phones: [{ label: 'Внутренний', number: '14-70' }],
    },
    imported: {
      id: 'i1',
      fullName: 'Смирнов Николай Петрович',
      position: 'Менеджер по работе с клиентами',
      division: 'Коммерческая дирекция (КМРЦ)',
      department: 'Отдел продаж',
      phones: [
        { label: 'Внутренний', number: '14-71' },
        { label: 'Мобильный', number: '+7 916 240-77-90' },
      ],
    },
  },
  {
    manual: {
      id: 'm2',
      fullName: 'Иванов Иван Сергеевич',
      position: 'Главный бухгалтер',
      division: 'Административная дирекция (АБВН)',
      department: 'Бухгалтерия',
      phones: [{ label: 'Внутренний', number: '12-46' }],
    },
    imported: {
      id: 'i2',
      fullName: 'Иванов Иван Сергеевич',
      position: 'Заместитель главного бухгалтера',
      division: 'Административная дирекция (АБВН)',
      department: 'Бухгалтерия',
      phones: [
        { label: 'Внутренний', number: '12-47' },
        { label: 'Мобильный', number: '+7 900 765-43-21' },
      ],
    },
  },
  {
    manual: {
      id: 'm3',
      fullName: 'Королёв Пётр Андреевич',
      position: 'Инженер-программист',
      division: 'Дирекция по разработке (РЗРБ)',
      department: 'Отдел бэкенда',
      phones: [{ label: 'Внутренний', number: '13-27' }],
    },
    imported: {
      id: 'i3',
      fullName: 'Королёв Пётр Андреевич',
      position: 'Ведущий инженер-программист',
      division: 'Дирекция по разработке (РЗРБ)',
      department: 'Отдел бэкенда',
      phones: [
        { label: 'Внутренний', number: '13-28' },
        { label: 'Мобильный', number: '+7 921 555-01-14' },
      ],
    },
  },
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

async function startServer() {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const relative = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = join(WEB_ROOT, relative);
    if (!file.startsWith(WEB_ROOT)) {
      response.writeHead(403).end();
      return;
    }
    try {
      const body = await readFile(file);
      response.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      response.end(body);
    } catch {
      response.writeHead(404).end('not found');
    }
  });
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  return { server, port: server.address().port };
}

function mockScript() {
  return `
    (() => {
      const contacts = ${JSON.stringify(CONTACTS)};
      const settings = ${JSON.stringify(SETTINGS)};
      const duplicates = ${JSON.stringify(DUPLICATES)};
      let name = 'Смирнов Николай';
      const contactsListeners = [];
      const focusListeners = [];
      window.phonebook = {
        getContacts: async () => contacts,
        getSettings: async () => settings,
        saveSettings: async () => ({ ok: true }),
        pickSourceFile: async () => ({
          ok: true,
          sourcePath: settings.sourcePath,
          fileName: 'Адресная книга.xlsx',
          contactCount: contacts.length,
        }),
        reimport: async () => ({
          ok: true,
          sourcePath: settings.sourcePath,
          fileName: 'Адресная книга.xlsx',
          contactCount: contacts.length,
        }),
        updateContact: async () => ({ ok: true }),
        deleteContact: async () => ({ ok: true }),
        tryHotkey: async () => true,
        getSetupMode: async () => 'first-run',
        openContactForm: (fullName) => { name = fullName; },
        getContactFormName: async () => name,
        addContact: async () => ({ ok: true, id: 'new' }),
        getImportDuplicates: async () => duplicates,
        hide: () => {},
        onContactsChanged: (cb) => contactsListeners.push(cb),
        onFocusAndSelect: (cb) => focusListeners.push(cb),
      };
    })();
  `;
}

async function openPage(browser, port, route, viewport) {
  const page = await browser.newPage({
    viewport,
    deviceScaleFactor: 2,
    locale: 'ru-RU',
    colorScheme: 'light',
  });
  await page.addInitScript(mockScript());
  await page.goto(`http://127.0.0.1:${port}/index.html#/${route}`);
  await page.waitForTimeout(500);
  return page;
}

// Скриншот кладётся на нейтральный фон с мягкой тенью: так картинки читаются
// и в светлой, и в тёмной теме README, а прозрачные углы панели не повисают
// на фоне страницы.
async function shot(browser, element, file, { dark = false } = {}) {
  const png = await element.screenshot({ omitBackground: true });
  const background = dark
    ? 'linear-gradient(160deg, #23272f 0%, #181b21 55%, #111318 100%)'
    : 'linear-gradient(160deg, #eef2f8 0%, #e4eaf2 55%, #dbe3ee 100%)';
  const shadow = dark
    ? '0 24px 48px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.08)'
    : '0 24px 48px rgba(15, 23, 42, 0.18), 0 4px 12px rgba(15, 23, 42, 0.12)';
  const context = await browser.newContext({
    viewport: { width: 1400, height: 1600 },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  await page.setContent(`
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; }
      .stage {
        display: inline-block;
        padding: 36px;
        background: ${background};
      }
      img {
        display: block;
        border-radius: 12px;
        box-shadow: ${shadow};
      }
    </style>
    <div class="stage"><img src="data:image/png;base64,${png.toString('base64')}"></div>
  `);
  await page.waitForFunction(() => document.querySelector('img')?.complete === true);
  const size = await page.evaluate(() => {
    const image = document.querySelector('img');
    return { width: image.naturalWidth, height: image.naturalHeight };
  });
  // Картинка снята в 2x: показываем её в CSS-пикселях, чтобы остаться резкой
  // на Retina и не раздувать ширину README.
  await page.evaluate(({ width }) => {
    document.querySelector('img').style.width = `${width / 2}px`;
  }, size);
  await page.locator('.stage').screenshot({ path: join(OUT, file) });
  await context.close();
}

async function capturePanel(browser, port) {
  const page = await openPage(browser, port, 'search', { width: 620, height: 420 });
  await page.getByTestId('search-input').waitFor();

  await shot(browser, page.locator('.panel'), 'search-panel.png');

  await page.getByTestId('search-input').fill('отдел');
  await page.waitForTimeout(200);
  await shot(browser, page.locator('.panel'), 'search-query.png');

  await page.getByTestId('search-input').fill('отдел');
  await page.getByTestId('contact-menu').click();
  await page.waitForTimeout(150);
  await shot(browser, page.locator('.panel'), 'search-actions.png');

  await page.getByTestId('edit-contact').click();
  await page.getByTestId('edit-position').fill('Руководитель отдела кадров');
  await page.waitForTimeout(200);
  await shot(browser, page.locator('.panel'), 'edit-contact.png');

  await page.getByTestId('edit-cancel').click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.getByTestId('search-input').fill('разработ');
  await page.waitForTimeout(200);
  await shot(browser, page.locator('.panel'), 'search-dark.png', { dark: true });

  await page.close();
}

async function captureSetup(browser, port) {
  const page = await openPage(browser, port, 'setup', { width: 520, height: 420 });
  await page.getByTestId('setup-form').waitFor();
  // Имитируем выбор файла: до него кнопка «Готово» заблокирована.
  await page.getByTestId('pick-file').click();
  await page.waitForTimeout(200);
  await shot(browser, page.locator('body'), 'setup.png');
  await page.close();
}

async function captureContactForm(browser, port) {
  const page = await openPage(browser, port, 'contact', { width: 520, height: 600 });
  await page.getByTestId('contact-form').waitFor();
  await page.getByTestId('contact-full-name').fill('Иванов Иван');
  await page.getByTestId('contact-position').fill('Заместитель главного бухгалтера');
  await page.getByTestId('contact-division').fill('Административная дирекция (АБВН)');
  await page.getByTestId('contact-department').fill('Бухгалтерия');
  await page.getByTestId('contact-phone-label-0').fill('Внутренний');
  await page.getByTestId('contact-phone-number-0').fill('12-47');
  await page.getByTestId('contact-add-phone').click();
  await page.getByTestId('contact-phone-label-1').fill('Мобильный');
  await page.getByTestId('contact-phone-number-1').fill('+7 900 765-43-99');
  await page.waitForTimeout(200);
  await shot(browser, page.locator('body'), 'contact-form.png');
  await page.close();
}

async function captureDuplicates(browser, port) {
  const page = await openPage(browser, port, 'duplicates', { width: 560, height: 480 });
  await page.getByTestId('duplicates-close').waitFor();
  await page.evaluate(() => document.activeElement?.blur());
  await page.waitForTimeout(200);
  await shot(browser, page.locator('body'), 'duplicates.png');
  await page.close();
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const { server, port } = await startServer();
  // Edge есть на любой Windows, Chrome — запасной вариант для macOS/Linux.
  // Оба канала используют установленный браузер, а не скачивают Chromium.
  let browser;
  let launchError;
  for (const channel of ['msedge', 'chrome']) {
    try {
      browser = await chromium.launch({ channel, headless: true });
      break;
    } catch (error) {
      launchError = error;
    }
  }
  if (!browser) {
    throw new Error(`Не удалось запустить Edge или Chrome: ${launchError}`);
  }
  try {
    await capturePanel(browser, port);
    await captureSetup(browser, port);
    await captureContactForm(browser, port);
    await captureDuplicates(browser, port);
  } finally {
    await browser.close();
    await new Promise((done) => server.close(done));
  }
  console.log('screenshots written to', OUT);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

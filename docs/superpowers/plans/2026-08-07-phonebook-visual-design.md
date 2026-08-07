# Адресная книга — внешний вид — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Привести приложение к виду, описанному в `docs/superpowers/specs/2026-08-07-phonebook-visual-design.md`: лончер вроде Raycast вместо нынешней служебной формы, обе темы, внутренний номер в свёрнутой строке.

**Architecture:** Палитры живут переменными CSS в одном глобальном файле и переключаются медиа-запросом `prefers-color-scheme` — в Electron он уже следует за системной темой, поэтому ни IPC, ни подписки на `nativeTheme` не нужны. Всё, что можно вынести из шаблонов в чистые функции (выбор номера для свёрнутой строки, сборка строки «должность · подразделение · отдел» с пропуском пустых полей, выбор материала фона окна по платформе), выносится и покрывается Vitest; остальное проверяется e2e и глазами.

**Tech Stack:** Angular (standalone, signals), CSS custom properties, Electron `backgroundMaterial`/`vibrancy`, Vitest, Playwright.

**Prerequisite:** в рабочем дереве лежит незакоммиченная фикс-волна по финальному ревью Electron-обвязки (`hotkey-service.ts`, `main.ts`, `ipc-handlers.ts`, `startup-policy.ts`). Она приведена в собираемое состояние, но ревью не проходила. Её нужно отревьюить и закоммитить до начала этого плана — иначе диффы визуальной работы перемешаются с ней и ревью каждой задачи станет нечитаемым. Task 5 этого плана рассчитывает, что постоянный блок сообщения о недоступности хоткея из той волны уже существует.

## Global Constraints

- Тема следует за системой; переключателя в настройках нет. Обе палитры обязательны — светлую ветку нельзя оставить «на потом».
- Значения палитр берутся из спеки дословно. Тёмная: фон `#1c1c1f`, фокус `rgba(255,255,255,0.06)`, разделители `rgba(255,255,255,0.07)`, граница `rgba(255,255,255,0.09)`, текст `#f2f2f3` / `#9a9aa2` / `#6e6e76`, акцент `#378ADD`, полоса фокуса `#85B7EB`, подсветка `rgba(250,199,117,0.22)` на `#FAC775`. Светлая: фон `#fbfbfa`, фокус `rgba(0,0,0,0.045)`, разделители `rgba(0,0,0,0.08)`, граница `rgba(0,0,0,0.12)`, текст `#2c2c2a` / `#5f5e5a` / `#84837c`, акцент `#378ADD`, полоса фокуса `#185FA5`, подсветка `rgba(186,117,23,0.18)` на `#854F0B`.
- Кегли: поле ввода 17, ФИО 15, телефон 14, должность и путь 13, подписи полей 12. Начертания только 400 и 500.
- Скругления: окно панели 12 px, кнопки и поля 6 px, подсветка 3 px. Горизонтальные отступы 16 px. Свёрнутая строка 9 px по вертикали, раскрытая 11 px, между телефонами 5 px. Полоса у строки в фокусе 2 px.
- Номера набираются с `font-variant-numeric: tabular-nums`.
- Прозрачный фон только там, где система умеет: `backgroundMaterial: 'acrylic'` на Windows 11, `vibrancy: 'under-window'` на macOS, непрозрачный фон везде ещё. Недокументированных вызовов WinAPI не предпринимать.
- Системную рамку окна настроек не перекрашивать.
- Все существующие `data-testid` сохраняются. Разметка меняется, контракт для e2e — нет.
- Renderer не имеет типов Node: `process` там — ошибка компиляции по построению.
- Поведение из первой спеки не меняется нигде, кроме одного пункта: свёрнутая строка теперь показывает внутренний номер.

---

## File Structure

```
angular.json                                 добавляется глобальный стиль в build.options.styles
src/renderer/styles.css                      создаётся: обе палитры переменными + сброс
src/renderer/app/
  contact-display.ts                         создаётся: primaryPhone, metaSegments
  contact-display.test.ts                    создаётся
  search-panel.component.html                переписывается разметка строки
  search-panel.component.css                 переписывается целиком
  search-panel.component.ts                  прокидывает primaryPhone и metaSegments в шаблон
  highlight.component.ts                     цвета подсветки из переменных
  setup-form.component.html                  переключатель вместо галочки
  setup-form.component.css                   переписывается целиком
  hotkey-capture.component.ts                клавиши-капсулы вместо строки текста
src/main/
  window-appearance.ts                       создаётся: backgroundOptions(platform, release)
  window-appearance.test.ts                  создаётся
  popup-window.ts                            применяет backgroundOptions
e2e/app.spec.ts                              проверка номера в свёрнутой строке и палитры
```

---

### Task 1: Глобальные палитры и подключение темы

**Files:**
- Create: `src/renderer/styles.css`
- Modify: `angular.json`
- Modify: `e2e/app.spec.ts`

**Interfaces:**
- Produces: переменные CSS `--bg`, `--bg-focus`, `--hairline`, `--border`, `--text`, `--text-2`, `--text-3`, `--accent`, `--rail`, `--hl-bg`, `--hl-text` — их используют все последующие задачи вместо литеральных цветов.

Никакого IPC для темы не нужно: Chromium внутри Electron отдаёт `prefers-color-scheme` по системной теме и обновляет его на лету.

- [ ] **Step 1: Создать `src/renderer/styles.css`**

```css
:root {
  --bg: #fbfbfa;
  --bg-focus: rgba(0, 0, 0, 0.045);
  --hairline: rgba(0, 0, 0, 0.08);
  --border: rgba(0, 0, 0, 0.12);
  --text: #2c2c2a;
  --text-2: #5f5e5a;
  --text-3: #84837c;
  --accent: #378add;
  --rail: #185fa5;
  --hl-bg: rgba(186, 117, 23, 0.18);
  --hl-text: #854f0b;
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #1c1c1f;
    --bg-focus: rgba(255, 255, 255, 0.06);
    --hairline: rgba(255, 255, 255, 0.07);
    --border: rgba(255, 255, 255, 0.09);
    --text: #f2f2f3;
    --text-2: #9a9aa2;
    --text-3: #6e6e76;
    --accent: #378add;
    --rail: #85b7eb;
    --hl-bg: rgba(250, 199, 117, 0.22);
    --hl-text: #fac775;
  }
}

* {
  box-sizing: border-box;
}

html,
body {
  margin: 0;
  height: 100%;
  background: transparent;
  color: var(--text);
  font-family: system-ui, sans-serif;
}
```

`background: transparent` у `body` обязателен: без него непрозрачный фон страницы перекроет acrylic и vibrancy, которые появятся в Task 2.

- [ ] **Step 2: Подключить стиль в `angular.json`**

В `projects.renderer.architect.build.options` добавить рядом с `polyfills`:

```json
            "styles": ["src/renderer/styles.css"],
```

- [ ] **Step 3: Собрать и убедиться, что стиль попал в бандл**

Run: `pnpm build`
Expected: сборка успешна, в `dist/renderer/browser/` появился файл `styles-*.css`.

- [ ] **Step 4: Дописать e2e-проверку палитры**

В `e2e/app.spec.ts` добавить сценарий. Он проверяет не конкретный цвет, а что переменные объявлены и что тёмная ветка действительно отличается от светлой — то есть что медиа-запрос подключён, а не просто существует в файле.

```ts
test('the palette variables are defined and the dark branch differs', async ({ launchApp }) => {
  const { app } = await launchApp({ seedCache: true });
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
```

Использовать те же помощники `launchApp`, `showPopup` и `windowByTestId`, что и остальные сценарии в файле — импорт уже есть.

- [ ] **Step 5: Запустить e2e**

Run: `pnpm e2e`
Expected: PASS, на один сценарий больше прежнего.

- [ ] **Step 6: Проверить, что ничего не сломалось**

Run: `pnpm test`
Expected: PASS.

Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add angular.json src/renderer/styles.css e2e/app.spec.ts
git commit -m "feat: add both colour palettes driven by prefers-color-scheme"
```

---

### Task 2: Материал фона окна по платформам

**Files:**
- Create: `src/main/window-appearance.ts`
- Test: `src/main/window-appearance.test.ts`
- Modify: `src/main/popup-window.ts`

**Interfaces:**
- Consumes: ничего.
- Produces: `backgroundOptions(platform: string, release: string): BackgroundOptions`, где `BackgroundOptions = { backgroundMaterial?: 'acrylic'; vibrancy?: 'under-window'; backgroundColor?: string }` — используется в `PopupWindow`.

Версия Windows определяется по `os.release()`: Windows 11 отдаёт мажорную `10` и сборку `22000` и выше. Именно с этой сборки работает `backgroundMaterial`.

- [ ] **Step 1: Написать падающие тесты**

```ts
import { describe, it, expect } from 'vitest';
import { backgroundOptions } from './window-appearance';

describe('backgroundOptions', () => {
  it('asks for acrylic on Windows 11', () => {
    expect(backgroundOptions('win32', '10.0.22631')).toEqual({ backgroundMaterial: 'acrylic' });
  });

  it('falls back to a solid colour on Windows 10', () => {
    expect(backgroundOptions('win32', '10.0.19045')).toEqual({ backgroundColor: '#1c1c1f' });
  });

  it('asks for vibrancy on macOS', () => {
    expect(backgroundOptions('darwin', '23.5.0')).toEqual({ vibrancy: 'under-window' });
  });

  it('falls back to a solid colour on Linux', () => {
    expect(backgroundOptions('linux', '6.8.0')).toEqual({ backgroundColor: '#1c1c1f' });
  });

  it('falls back to a solid colour when the Windows release cannot be parsed', () => {
    expect(backgroundOptions('win32', 'unknown')).toEqual({ backgroundColor: '#1c1c1f' });
  });
});
```

- [ ] **Step 2: Запустить тесты — убедиться, что падают**

Run: `pnpm test -- window-appearance`
Expected: FAIL — модуля нет.

- [ ] **Step 3: Реализовать**

```ts
export interface BackgroundOptions {
  backgroundMaterial?: 'acrylic';
  vibrancy?: 'under-window';
  backgroundColor?: string;
}

// Непрозрачный запасной вариант тёмный: панель чаще открывают поверх тёмного
// окружения, и тёмный фон на светлой системе заметен меньше, чем светлый на
// тёмной. На системах со стеклом цвет не виден вовсе.
const SOLID = '#1c1c1f';

const WINDOWS_11_BUILD = 22000;

export function backgroundOptions(platform: string, release: string): BackgroundOptions {
  if (platform === 'darwin') {
    return { vibrancy: 'under-window' };
  }

  if (platform === 'win32') {
    // os.release() на Windows выглядит как '10.0.22631'; Windows 11 — та же
    // мажорная версия, отличается только номером сборки.
    const build = Number(release.split('.')[2]);
    if (Number.isFinite(build) && build >= WINDOWS_11_BUILD) {
      return { backgroundMaterial: 'acrylic' };
    }
  }

  return { backgroundColor: SOLID };
}
```

- [ ] **Step 4: Запустить тесты — убедиться, что проходят**

Run: `pnpm test -- window-appearance`
Expected: PASS, 5 тестов.

- [ ] **Step 5: Применить в `PopupWindow`**

В `src/main/popup-window.ts` добавить импорты:

```ts
import { release } from 'os';
import { backgroundOptions } from './window-appearance';
```

и разложить результат в опции конструктора окна, рядом с уже существующими:

```ts
    this.browserWindow = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
      show: false,
      frame: false,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      ...backgroundOptions(process.platform, release()),
      webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false },
    });
```

- [ ] **Step 6: Проверить сборку и запуск**

Run: `pnpm build`
Expected: сборка успешна.

Run: `pnpm start`
Expected: приложение стартует, панель открывается из трея. На Windows 10 фон непрозрачный — это ожидаемо, а не дефект.

- [ ] **Step 7: Прогнать остальные проверки**

Run: `pnpm test`
Expected: PASS.

Run: `pnpm typecheck`
Expected: no errors.

Run: `pnpm e2e`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src/main/window-appearance.ts src/main/window-appearance.test.ts src/main/popup-window.ts
git commit -m "feat: use acrylic on Windows 11 and vibrancy on macOS"
```

---

### Task 3: Внутренний номер и путь в оргструктуре в свёрнутой строке

**Files:**
- Create: `src/renderer/app/contact-display.ts`
- Test: `src/renderer/app/contact-display.test.ts`
- Modify: `src/renderer/app/search-panel.component.ts`
- Modify: `src/renderer/app/search-panel.component.html`
- Modify: `e2e/app.spec.ts`

**Interfaces:**
- Consumes: `Contact` (`src/shared/contact.ts`), `normalizeText` и `RankedContact` (`src/renderer/search/search.service.ts`).
- Produces: `primaryPhone(contact: Contact): string | null`, `metaSegments(contact: Contact): MetaSegment[]`, где `MetaSegment = { field: 'position' | 'division' | 'department'; text: string }` — используются шаблоном панели в Task 4.

Это единственная задача плана, меняющая поведение. Спека внешнего вида отменяет правило первой спеки «телефоны только у раскрытого контакта».

- [ ] **Step 1: Написать падающие тесты**

```ts
import { describe, it, expect } from 'vitest';
import { primaryPhone, metaSegments } from './contact-display';
import type { Contact } from '../../shared/contact';

const contact = (over: Partial<Contact>): Contact => ({
  id: '1',
  fullName: 'Иванов Иван',
  position: '',
  division: '',
  department: '',
  phones: [],
  ...over,
});

describe('primaryPhone', () => {
  it('prefers the phone labelled внутренний', () => {
    const c = contact({
      phones: [
        { label: 'Мобильный', number: '+7 900 000-00-00' },
        { label: 'Внутренний', number: '12-46' },
      ],
    });
    expect(primaryPhone(c)).toBe('12-46');
  });

  it('matches the label regardless of case and ё', () => {
    const c = contact({ phones: [{ label: 'ВНУТРЕННИЙ', number: '15-02' }] });
    expect(primaryPhone(c)).toBe('15-02');
  });

  it('falls back to the first phone when no internal one exists', () => {
    const c = contact({
      phones: [
        { label: 'Мобильный', number: '+7 900 111-22-33' },
        { label: 'Факс', number: '+7 495 000-00-00' },
      ],
    });
    expect(primaryPhone(c)).toBe('+7 900 111-22-33');
  });

  it('returns null when the contact has no phones', () => {
    expect(primaryPhone(contact({}))).toBeNull();
  });
});

describe('metaSegments', () => {
  it('returns position, division and department in order', () => {
    const c = contact({ position: 'Инженер', division: 'Дирекция', department: 'Отдел' });
    expect(metaSegments(c)).toEqual([
      { field: 'position', text: 'Инженер' },
      { field: 'division', text: 'Дирекция' },
      { field: 'department', text: 'Отдел' },
    ]);
  });

  it('drops empty fields so no dangling separator is rendered', () => {
    const c = contact({ position: 'Кладовщик', division: 'Административная дирекция' });
    expect(metaSegments(c)).toEqual([
      { field: 'position', text: 'Кладовщик' },
      { field: 'division', text: 'Административная дирекция' },
    ]);
  });

  it('returns an empty list when every field is empty', () => {
    expect(metaSegments(contact({}))).toEqual([]);
  });
});
```

- [ ] **Step 2: Запустить тесты — убедиться, что падают**

Run: `pnpm test -- contact-display`
Expected: FAIL — модуля нет.

- [ ] **Step 3: Реализовать**

```ts
import type { Contact } from '../../shared/contact';
import { normalizeText } from '../search/search.service';

export interface MetaSegment {
  field: 'position' | 'division' | 'department';
  text: string;
}

const INTERNAL_LABEL = 'внутренний';

/**
 * Номер для свёрнутой строки. Метка сравнивается той же нормализацией, что и
 * поиск, — иначе «ВНУТРЕННИЙ» из чужого файла не совпал бы с ожидаемым.
 */
export function primaryPhone(contact: Contact): string | null {
  const internal = contact.phones.find((phone) => normalizeText(phone.label) === INTERNAL_LABEL);
  if (internal) {
    return internal.number;
  }
  return contact.phones[0]?.number ?? null;
}

/**
 * Непустые поля пути в оргструктуре по порядку. Шаблон ставит разделители
 * между сегментами, поэтому пустое поле не должно доходить до него: иначе на
 * экране остаётся висящая точка.
 */
export function metaSegments(contact: Contact): MetaSegment[] {
  const all: MetaSegment[] = [
    { field: 'position', text: contact.position },
    { field: 'division', text: contact.division },
    { field: 'department', text: contact.department },
  ];
  return all.filter((segment) => segment.text.length > 0);
}
```

- [ ] **Step 4: Запустить тесты — убедиться, что проходят**

Run: `pnpm test -- contact-display`
Expected: PASS, 7 тестов.

- [ ] **Step 5: Прокинуть в компонент**

В `src/renderer/app/search-panel.component.ts` добавить импорт и два метода рядом с существующим `rangesFor`:

```ts
import { metaSegments, primaryPhone, type MetaSegment } from './contact-display';
```

```ts
  segmentsFor(result: RankedContact): MetaSegment[] {
    return metaSegments(result.contact);
  }

  numberFor(result: RankedContact): string | null {
    return primaryPhone(result.contact);
  }
```

- [ ] **Step 6: Переписать разметку строки в `search-panel.component.html`**

Заменить содержимое блока `@for (result of visibleResults(); ...)` на:

```html
      <div
        data-testid="result-row"
        class="row"
        [class.focused]="i === focusedIndex()"
        (click)="onRowClick(i)"
      >
        <div class="head">
          <span class="name">
            <app-highlight [text]="result.contact.fullName" [ranges]="rangesFor(result, 'fullName')" />
          </span>
          @if (i !== focusedIndex()) {
            <span data-testid="row-number" class="number">{{ numberFor(result) ?? '—' }}</span>
          }
        </div>

        <div class="meta">
          @for (segment of segmentsFor(result); track segment.field; let last = $last) {
            <app-highlight [text]="segment.text" [ranges]="rangesFor(result, segment.field)" />
            @if (!last) {
              <span class="dot">·</span>
            }
          }
        </div>

        @if (i === focusedIndex()) {
          <div data-testid="row-phones" class="phones">
            @for (phone of result.contact.phones; track phone.number) {
              <div class="phone"><span class="label">{{ phone.label }}</span>{{ phone.number }}</div>
            }
          </div>
        }
      </div>
```

Номер показывается только у свёрнутых строк: у раскрытой он и так виден ниже в полном списке телефонов.

- [ ] **Step 7: Дописать e2e-проверку**

В `e2e/app.spec.ts` добавить:

```ts
test('collapsed rows show the internal number and the focused row does not', async ({
  launchApp,
}) => {
  const { app } = await launchApp({ seedCache: true });
  await showPopup(app);
  const window = await windowByTestId(app, 'search-input');

  const focused = window.locator('[data-testid="result-row"].focused');
  await expect(focused.locator('[data-testid="row-number"]')).toHaveCount(0);
  await expect(focused.locator('[data-testid="row-phones"]')).toBeVisible();

  const collapsed = window.locator('[data-testid="result-row"]:not(.focused)').first();
  await expect(collapsed.locator('[data-testid="row-number"]')).toBeVisible();
});
```

Сид в `e2e/fixtures.ts` содержит контакт «Иванов Иван» с телефоном «Внутренний» `12-46` и «Сидоров Алексей» без телефонов вовсе — второй показывает прочерк. Проверить, что сид действительно такой, и при необходимости не менять его: он же используется остальными сценариями.

- [ ] **Step 8: Прогнать всё**

Run: `pnpm test`
Expected: PASS.

Run: `pnpm typecheck`
Expected: no errors.

Run: `pnpm e2e`
Expected: PASS, включая новый сценарий.

- [ ] **Step 9: Commit**

```bash
git add src/renderer/app/contact-display.ts src/renderer/app/contact-display.test.ts src/renderer/app/search-panel.component.ts src/renderer/app/search-panel.component.html e2e/app.spec.ts
git commit -m "feat: show the internal number on collapsed contact rows"
```

---

### Task 4: Оформление панели поиска

**Files:**
- Modify: `src/renderer/app/search-panel.component.css`
- Modify: `src/renderer/app/search-panel.component.html`
- Modify: `src/renderer/app/highlight.component.ts`

**Interfaces:**
- Consumes: переменные палитры из Task 1, разметку из Task 3.
- Produces: ничего для последующих задач.

- [ ] **Step 1: Добавить иконку лупы в поле ввода**

В `search-panel.component.html` обернуть `input` в контейнер и поставить перед ним значок. Значок рисуется символом, а не шрифтом иконок: тащить зависимость ради одной лупы не стоит.

```html
  <div class="query-row">
    <span class="query-icon" aria-hidden="true">⌕</span>
    <input
      #queryInput
      data-testid="search-input"
      class="query"
      type="text"
      autocomplete="off"
      placeholder="Поиск по книге"
      [value]="query()"
      (input)="onQueryInput($any($event.target).value)"
      (keydown)="onKeyDown($event)"
    />
  </div>
```

- [ ] **Step 2: Переписать `search-panel.component.css` целиком**

```css
:host {
  display: block;
  height: 100vh;
}

.panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg);
  border: 0.5px solid var(--border);
  border-radius: 12px;
  overflow: hidden;
}

.query-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 16px;
  border-bottom: 0.5px solid var(--hairline);
}

.query-icon {
  color: var(--text-3);
  font-size: 20px;
  line-height: 1;
}

.query {
  flex: 1;
  border: none;
  background: transparent;
  color: var(--text);
  padding: 14px 0;
  font-size: 17px;
  font-family: inherit;
  outline: none;
}

.query::placeholder {
  color: var(--text-3);
}

.results {
  flex: 1;
  overflow-y: auto;
  padding: 6px 0;
}

.row {
  padding: 9px 16px 9px 18px;
  cursor: default;
}

.row.focused {
  padding: 11px 16px 11px 16px;
  background: var(--bg-focus);
  border-left: 2px solid var(--rail);
}

.head {
  display: flex;
  align-items: baseline;
  gap: 12px;
}

.name {
  flex: 1;
  min-width: 0;
  font-size: 15px;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.number {
  font-size: 14px;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.meta {
  font-size: 13px;
  color: var(--text-2);
  margin-top: 2px;
}

.dot {
  margin: 0 5px;
}

.phones {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.phone {
  font-size: 14px;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.label {
  display: inline-block;
  width: 100px;
  color: var(--text-3);
}

.empty {
  padding: 28px 16px;
  color: var(--text-3);
  text-align: center;
  font-size: 13px;
}
```

Отступ слева у свёрнутой строки 18 px, а у раскрытой 16 px — вместе с полосой 2 px текст остаётся на одной вертикали и не прыгает при перемещении фокуса.

- [ ] **Step 3: Перевести подсветку на переменные**

В `src/renderer/app/highlight.component.ts` заменить строку стилей на:

```ts
  styles: [`mark { background: var(--hl-bg); color: var(--hl-text); border-radius: 3px; padding: 0 2px; }`],
```

- [ ] **Step 4: Собрать и посмотреть глазами**

Run: `pnpm build`
Expected: сборка успешна.

Run: `pnpm start`
Expected: панель открывается из трея; фокус на первой строке с полосой слева, у остальных справа виден номер, совпадения подсвечены, текст не прыгает при движении стрелками.

- [ ] **Step 5: Прогнать проверки**

Run: `pnpm test`
Expected: PASS.

Run: `pnpm typecheck`
Expected: no errors.

Run: `pnpm e2e`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/app/search-panel.component.css src/renderer/app/search-panel.component.html src/renderer/app/highlight.component.ts
git commit -m "feat: restyle the search panel as a launcher"
```

---

### Task 5: Оформление экрана первого запуска и настроек

**Files:**
- Modify: `src/renderer/app/hotkey-capture.component.ts`
- Modify: `src/renderer/app/setup-form.component.html`
- Modify: `src/renderer/app/setup-form.component.css`

**Interfaces:**
- Consumes: переменные палитры из Task 1.
- Produces: ничего.

`data-testid="hotkey-capture"` остаётся на той же кнопке — иначе поедут e2e. Поведение захвата не трогать вообще: меняется только то, что внутри кнопки.

- [ ] **Step 1: Показать комбинацию клавишами-капсулами**

В `src/renderer/app/hotkey-capture.component.ts` заменить шаблон и стили. Логика класса, включая `buildAccelerator`, `KEY_ALIASES` и обработчик, остаётся без единой правки.

```ts
  template: `
    <button
      data-testid="hotkey-capture"
      type="button"
      class="capture"
      [class.recording]="recording()"
      (click)="startRecording()"
      (keydown)="onKeyDown($event)"
    >
      @if (recording()) {
        <span class="hint">Нажмите сочетание…</span>
      } @else if (value) {
        @for (key of keys(); track key) {
          <kbd>{{ key }}</kbd>
        }
      } @else {
        <span class="hint">Не назначено</span>
      }
    </button>
    @if (error()) {
      <div class="error">{{ error() }}</div>
    }
  `,
  styles: [
    `.capture {
       display: flex;
       align-items: center;
       gap: 5px;
       min-height: 33px;
       padding: 4px 8px;
       background: transparent;
       border: 0.5px solid var(--border);
       border-radius: 6px;
       cursor: default;
     }
     .capture.recording { border-color: var(--accent); }
     .hint { color: var(--text-3); font-size: 13px; padding: 0 4px; }
     kbd {
       background: var(--bg-focus);
       border: 0.5px solid var(--border);
       border-radius: 5px;
       padding: 4px 8px;
       font-family: ui-monospace, monospace;
       font-size: 13px;
       color: var(--text);
     }
     .error { color: #e24b4a; font-size: 13px; margin-top: 6px; }`,
  ],
```

и добавить в класс рядом с сигналами:

```ts
  readonly keys = computed(() => (this.value ? this.value.split('+') : []));
```

Импортировать `computed` из `@angular/core`. `value` приходит через `@Input`, поэтому оберните его в сигнал, если `computed` от простого поля не пересчитывается: замените `@Input() value = ''` на пару «сигнал + сеттер», как это уже сделано в `HighlightComponent`.

- [ ] **Step 2: Заменить галочку автозапуска переключателем**

В `src/renderer/app/setup-form.component.html` заменить блок `label.field.checkbox` на:

```html
  <label class="field switch-row">
    <input
      data-testid="autostart"
      type="checkbox"
      class="switch-input"
      [checked]="autostart()"
      (change)="onAutostartChange($any($event.target).checked)"
    />
    <span class="switch" aria-hidden="true"></span>
    <span class="switch-label">Запускать при входе в систему</span>
  </label>
```

Настоящий `input[type=checkbox]` остаётся в разметке и сохраняет `data-testid` — он просто спрятан, а рисуется соседний элемент. Иначе e2e не сможет переключить состояние.

- [ ] **Step 3: Переписать `setup-form.component.css` целиком**

```css
:host {
  display: block;
  background: var(--bg);
  min-height: 100vh;
}

.setup {
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 20px;
  color: var(--text);
}

.intro {
  margin: 0;
  color: var(--text-2);
  font-size: 13px;
  line-height: 1.6;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.label {
  font-size: 12px;
  color: var(--text-2);
}

.row {
  display: flex;
  gap: 8px;
}

.status {
  font-size: 12px;
  color: var(--text-3);
}

button {
  background: transparent;
  border: 0.5px solid var(--border);
  border-radius: 6px;
  color: var(--text);
  font-family: inherit;
  font-size: 13px;
  padding: 7px 14px;
}

.switch-row {
  flex-direction: row;
  align-items: center;
  gap: 9px;
}

.switch-input {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
}

.switch {
  position: relative;
  flex: 0 0 auto;
  width: 34px;
  height: 19px;
  border-radius: 10px;
  background: var(--bg-focus);
  border: 0.5px solid var(--border);
}

.switch::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--text-2);
}

.switch-input:checked + .switch {
  background: var(--accent);
  border-color: var(--accent);
}

.switch-input:checked + .switch::after {
  left: 17px;
  background: #ffffff;
}

.switch-label {
  font-size: 13px;
}

.error {
  color: #e24b4a;
  font-size: 13px;
}

.done {
  align-self: flex-end;
  margin-top: 4px;
  background: var(--accent);
  border-color: var(--accent);
  color: #ffffff;
  padding: 8px 20px;
}

.done:disabled {
  opacity: 0.45;
}
```

- [ ] **Step 4: Оформить постоянный блок недоступности хоткея**

Блок, добавленный фикс-волной финального ревью, оформить тем же приглушённым стилем, что и `.status`, и разместить сразу под полем захвата. Если в вашем дереве этого блока нет — значит фикс-волна не закоммичена; остановитесь и сообщите об этом, не добавляя блок самостоятельно.

- [ ] **Step 5: Собрать и посмотреть глазами**

Run: `pnpm build`
Expected: сборка успешна.

Run: `pnpm start`
Expected: на чистом профиле открывается экран первого запуска в новом оформлении; комбинация показана отдельными клавишами; переключатель автозапуска работает мышью.

- [ ] **Step 6: Прогнать всё**

Run: `pnpm test`
Expected: PASS.

Run: `pnpm typecheck`
Expected: no errors.

Run: `pnpm e2e`
Expected: PASS — сценарий первого запуска опирается на `data-testid`, которые сохранены.

- [ ] **Step 7: Commit**

```bash
git add src/renderer/app/hotkey-capture.component.ts src/renderer/app/setup-form.component.html src/renderer/app/setup-form.component.css
git commit -m "feat: restyle the first-run and settings screen"
```

---

## Self-Review Notes

- **Покрытие спеки:** тема и обе палитры (Task 1), прозрачность по платформам (Task 2), изменение поведения со внутренним номером и пропуск пустых полей пути (Task 3), панель целиком — поле ввода, свёрнутая и раскрытая строки, подсветка, пустой результат (Task 3–4), экран настроек с клавишами-капсулами и переключателем (Task 5). Геометрия и кегли разложены по CSS Task 4 и Task 5. Раздел «Вне объёма» не реализуется нигде: анимаций, иконок у строк, переключателя темы и перекраски рамки в плане нет.
- **Плейсхолдеры:** отсутствуют, кроме одного намеренного указания в Task 5 Step 4 — там исполнителю велено остановиться, если предпосылка не выполнена, а не додумывать.
- **Согласованность типов:** `MetaSegment.field` (Task 3) совпадает с типом параметра `rangesFor(result, field)`, который уже существует в компоненте и принимает `FieldMatch['field']`; `primaryPhone` возвращает `string | null`, и шаблон подставляет `'—'` через `??`. Переменные CSS из Task 1 используются под теми же именами в Task 4 и Task 5.

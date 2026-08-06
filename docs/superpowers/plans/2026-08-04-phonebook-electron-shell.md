# Адресная книга — Electron-обвязка и UI — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Собрать поверх готового слоя данных и поиска работающее резидентное приложение: main-процесс с окнами, треем и глобальным хоткеем, preload-мост, Angular-renderer с плавающей панелью поиска и экраном настроек, e2e-тесты и упаковка под три платформы.

**Architecture:** Main-процесс владеет данными и системной интеграцией, renderer — поиском и отрисовкой. Между ними — `contextBridge` с фиксированным контрактом `window.phonebook`. Логика, которую можно вынести из Angular-компонентов в чистые функции и классы (навигация фокусом, удержание фокуса при реимпорте, состояние хранилища контактов), выносится и покрывается Vitest; поведение UI целиком проверяется Playwright-тестами через `_electron.launch()`. Angular-компоненты остаются тонкими — юнит-тестов на компоненты нет намеренно, чтобы не тащить jsdom-стенд Angular ради логики, уже покрытой на уровне чистых функций и e2e.

**Tech Stack:** Electron, Angular (standalone-компоненты, hash-роутинг для `file://`), TypeScript, Vitest, Playwright (`@playwright/test` + `_electron`), electron-builder, pnpm.

**Prerequisite:** План `docs/superpowers/plans/2026-08-04-phonebook-core-data-search.md` выполнен полностью. Этот план опирается на уже существующие модули:

- `src/shared/contact.ts` — `Contact`, `Phone`
- `src/shared/settings.ts` — `Settings`, `DEFAULT_SETTINGS`
- `src/main/contact-repository.ts` — `ContactRepository`, `LoadCacheResult`, `CURRENT_SCHEMA_VERSION`
- `src/main/settings-store.ts` — `SettingsStore`, `AutostartSetter`
- `src/main/excel-importer.ts` — `importContacts(path): Promise<Contact[]>`, `ImportError`
- `src/renderer/search/search.service.ts` — `search(contacts, query): RankedContact[]`, `RankedContact`, `FieldMatch`

## Global Constraints

- Три платформы: Windows, Linux, macOS. Сеть не используется, данные только читаются.
- `contextIsolation: true`, `nodeIntegration: false`. Renderer никогда не обращается к файлам напрямую.
- Данные лежат в `app.getPath('userData')`: `contacts.json` и `settings.json` — раздельные файлы.
- Панель поиска: безрамочное окно ~620×420, по центру активного экрана, `alwaysOnTop`, без записи в панели задач. Скрывается, не уничтожается.
- Окно первого запуска и настроек: обычное окно с рамкой ~520×420.
- Хоткей по умолчанию: `Ctrl+Shift+Space`, на macOS `Cmd+Shift+Space`.
- Проверка хоткея при выборе — временная регистрация с немедленным снятием; действующий хоткей меняется только при сохранении.
- Escape и потеря фокуса скрывают панель; запрос, результаты и фокус сохраняются.
- Фокус встаёт на первый результат при каждом изменении запроса. Раскрыт всегда ровно один контакт — тот, что в фокусе.
- `Enter` не задействован. Копирование в буфер не реализуется.
- Список рисуется порциями по 50 контактов; виртуальный скролл не используется.
- В dev-режиме скрытие по потере фокуса отключается флагом, иначе DevTools неработоспособны.
- Глобальный хоткей в e2e не проверяется — панель показывается внутренним тестовым триггером.

---

## File Structure

```
angular.json                     конфиг Angular CLI: sourceRoot = src/renderer
tsconfig.json                    базовый конфиг (общие опции)
tsconfig.main.json               main + preload + shared → CommonJS, dist/
tsconfig.app.json                renderer → Angular
tsconfig.spec.json               тесты → только проверка типов, без эмита
playwright.config.ts             конфиг e2e
electron-builder.yml             конфиг упаковки
src/
  shared/
    ipc.ts                       IPC-каналы и типы ImportResult, SaveResult, SetupMode
    phonebook-api.ts             контракт моста PhonebookApi
  preload/
    preload.ts                   contextBridge → window.phonebook
  main/
    main.ts                      точка входа: bootstrap, порядок старта, edge cases
    app-context.ts               сборка зависимостей (пути, репозиторий, настройки)
    ipc-handlers.ts              регистрация ipcMain.handle
    hotkey-service.ts            HotkeyService (инжектируемый globalShortcut)
    hotkey-service.test.ts
    popup-window.ts              PopupWindow
    setup-window.ts              SetupWindow
    tray-menu.ts                 TrayMenu
  renderer/
    index.html                   единственный HTML для обоих окон
    phonebook-api.d.ts           объявление window.phonebook
    main.ts                      bootstrapApplication + роуты
    app/
      contact-store.ts           ContactStore — контакты в памяти + подписка
      contact-store.test.ts
      focus-navigation.ts        nextFocusIndex, retainFocusIndex — чистые функции
      focus-navigation.test.ts
      search-panel.component.ts  панель поиска
      highlight.component.ts          подсветка совпадений по FieldMatch[]
      search-panel.component.html
      search-panel.component.css
      setup-form.component.ts    первый запуск и настройки
      setup-form.component.html
      setup-form.component.css
      hotkey-capture.component.ts  поле захвата хоткея (переиспользуется)
e2e/
  app.spec.ts                    сценарии Playwright
  fixtures.ts                    запуск приложения с временным userData
```

---

### Task 1: Electron- и Angular-скаффолдинг, сборка, smoke-запуск

**Files:**
- Modify: `package.json`
- Modify: `tsconfig.json`
- Create: `tsconfig.main.json`
- Create: `tsconfig.app.json`
- Create: `tsconfig.spec.json`
- Create: `angular.json`
- Create: `src/renderer/index.html`
- Create: `src/renderer/main.ts`
- Create: `src/renderer/app/app.component.ts`
- Create: `src/main/main.ts`
- Create: `playwright.config.ts`
- Test: `e2e/app.spec.ts`

**Interfaces:**
- Produces: сборочные команды `pnpm build:main`, `pnpm build:renderer`, `pnpm build`, `pnpm e2e`; `dist/main/main.js` как `main` в `package.json` — от них зависят все дальнейшие задачи.

- [ ] **Step 1: Установить зависимости**

```bash
pnpm add -D electron @playwright/test
pnpm add -D @angular/cli @angular/compiler-cli @angular/build
# Angular объявляет peer-зависимость typescript >=6.0 <6.1. Установленный ядром
# TypeScript 7 роняет @angular/compiler-cli ещё до чтения исходников, поэтому
# версия прижимается к поддерживаемому Angular диапазону.
pnpm add -D typescript@~6.0.3
pnpm add @angular/core @angular/common @angular/platform-browser @angular/router zone.js rxjs tslib
```

- [ ] **Step 2: Переписать `tsconfig.json` как базовый конфиг**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022"],
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true
  },
  "files": [],
  "references": [
    { "path": "./tsconfig.main.json" },
    { "path": "./tsconfig.app.json" },
    { "path": "./tsconfig.spec.json" }
  ]
}
```

- [ ] **Step 3: Создать `tsconfig.main.json`**

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "composite": true,
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "types": ["node"],
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src/main/**/*.ts", "src/preload/**/*.ts", "src/shared/**/*.ts"],
  "exclude": ["src/**/*.test.ts"]
}
```

- [ ] **Step 4: Создать `tsconfig.app.json`**

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "composite": true,
    "module": "ES2022",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM"],
    "experimentalDecorators": true,
    "useDefineForClassFields": false,
    "types": [],
    "outDir": "./out-tsc/app"
  },
  "include": ["src/renderer/**/*.ts", "src/shared/**/*.ts"],
  "exclude": ["src/**/*.test.ts"]
}
```

`types: []` и отсутствие `src/preload/**` в `include` работают только вместе: без
второго `phonebook-api.d.ts` тянул бы `preload.ts` → `electron`, чей
`/// <reference types="node" />` возвращает глобалы Node мимо `types`.

- [ ] **Step 4a: Создать `tsconfig.spec.json`**

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "composite": true,
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "lib": ["ES2022", "DOM"],
    "types": ["node"],
    "experimentalDecorators": true,
    "useDefineForClassFields": false,
    "outDir": "./out-tsc/spec"
  },
  "include": ["src/**/*.test.ts", "src/**/*.ts"]
}
```

Тесты исключены из двух других проектов намеренно: `tsconfig.main.json` эмитит в
`dist/`, и скомпилированные тесты попали бы в пакет. Но без третьего проекта
`tsc -b` вообще перестал бы их видеть, и 59 тестов остались бы без проверки
типов, которую до этого давал `tsc --noEmit`. Этот проект ничего не эмитит
полезного (`out-tsc/spec` в `.gitignore`) и существует только ради типов.

- [ ] **Step 5: Создать `angular.json`**

```json
{
  "$schema": "./node_modules/@angular/cli/lib/config/schema.json",
  "version": 1,
  "projects": {
    "renderer": {
      "projectType": "application",
      "root": "",
      "sourceRoot": "src/renderer",
      "architect": {
        "build": {
          "builder": "@angular/build:application",
          "options": {
            "outputPath": { "base": "dist/renderer" },
            "index": "src/renderer/index.html",
            "browser": "src/renderer/main.ts",
            "tsConfig": "tsconfig.app.json",
            "baseHref": "./",
            "polyfills": ["zone.js"]
          },
          "configurations": {
            "production": { "optimization": true, "sourceMap": false },
            "development": { "optimization": false, "sourceMap": true }
          },
          "defaultConfiguration": "production"
        }
      }
    }
  }
}
```

- [ ] **Step 6: Создать `src/renderer/index.html`**

```html
<!doctype html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <title>Адресная книга</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body>
    <app-root></app-root>
  </body>
</html>
```

- [ ] **Step 7: Создать `src/renderer/app/app.component.ts`**

```ts
import { Component } from '@angular/core';

@Component({
  selector: 'app-root',
  standalone: true,
  template: '<p data-testid="app-shell">Адресная книга</p>',
})
export class AppComponent {}
```

- [ ] **Step 8: Создать `src/renderer/main.ts`**

Роутер появляется в Task 10, когда есть куда маршрутизировать. Здесь его нет намеренно: маршрут-заглушка на сам `AppComponent`, чей шаблон — `<router-outlet>`, отрисовал бы второй `<app-root>` внутри первого.

```ts
import { bootstrapApplication } from '@angular/platform-browser';
import { AppComponent } from './app/app.component';

bootstrapApplication(AppComponent).catch((err) => console.error(err));
```

- [ ] **Step 9: Создать минимальный `src/main/main.ts`**

```ts
import { app, BrowserWindow } from 'electron';
import { join } from 'path';

const RENDERER_INDEX = join(__dirname, '..', 'renderer', 'browser', 'index.html');

app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 520, height: 420, show: true });
  win.loadFile(RENDERER_INDEX);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
```

- [ ] **Step 10: Обновить `package.json`**

Заменить `"main"` и `"scripts"`:

```json
{
  "main": "dist/main/main.js",
  "scripts": {
    "build:main": "tsc -p tsconfig.main.json",
    "build:renderer": "ng build",
    "build": "pnpm build:main && pnpm build:renderer",
    "start": "pnpm build && electron .",
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc -b",
    "e2e": "pnpm build && playwright test"
  }
}
```

- [ ] **Step 11: Создать `playwright.config.ts`**

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  workers: 1,
  reporter: 'list',
});
```

- [ ] **Step 12: Написать падающий smoke-тест `e2e/app.spec.ts`**

```ts
import { test, expect, _electron as electron } from '@playwright/test';

test('app launches and renders the Angular root', async () => {
  const app = await electron.launch({ args: ['.'] });
  const window = await app.firstWindow();
  await expect(window.getByTestId('app-shell')).toHaveText('Адресная книга');
  await app.close();
});
```

- [ ] **Step 13: Запустить e2e — убедиться, что проходит**

Run: `pnpm e2e`
Expected: PASS, 1 passed.

- [ ] **Step 14: Проверить, что юнит-тесты предыдущего плана всё ещё зелёные**

Run: `pnpm test`
Expected: PASS — все тесты из плана ядра.

Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 15: Добавить артефакты сборки в `.gitignore`**

Дописать в `.gitignore`:

```
node_modules/
dist/
out-tsc/
test-results/
```

- [ ] **Step 16: Commit**

```bash
git add package.json tsconfig.json tsconfig.main.json tsconfig.app.json tsconfig.spec.json angular.json playwright.config.ts .gitignore src/main/main.ts src/renderer e2e pnpm-lock.yaml
git commit -m "chore: scaffold Electron main process and Angular renderer with smoke e2e"
```

---

### Task 2: IPC-контракт и preload-мост

**Files:**
- Create: `src/shared/ipc.ts`
- Create: `src/preload/preload.ts`
- Create: `src/preload/phonebook-api.d.ts`
- Test: `src/shared/ipc.test.ts`

**Interfaces:**
- Consumes: `Contact` (`src/shared/contact.ts`), `Settings` (`src/shared/settings.ts`).
- Produces: константы каналов `IPC_CHANNELS`, типы `ImportResult`, `SaveResult`, `SetupMode`, глобальный тип `window.phonebook` (`PhonebookApi`). Каналы использует Task 3 (`ipc-handlers.ts`), API — все renderer-задачи (Task 9–11).

- [ ] **Step 1: Написать падающий тест `src/shared/ipc.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { IPC_CHANNELS } from './ipc';

describe('IPC_CHANNELS', () => {
  it('namespaces every channel under phonebook:', () => {
    for (const channel of Object.values(IPC_CHANNELS)) {
      expect(channel.startsWith('phonebook:')).toBe(true);
    }
  });

  it('has no duplicate channel names', () => {
    const values = Object.values(IPC_CHANNELS);
    expect(new Set(values).size).toBe(values.length);
  });

  it('covers every bridge method required by the design', () => {
    expect(Object.keys(IPC_CHANNELS).sort()).toEqual(
      [
        'contactsChanged',
        'focusAndSelect',
        'getContacts',
        'getSettings',
        'getSetupMode',
        'hide',
        'pickSourceFile',
        'reimport',
        'saveSettings',
        'tryHotkey',
      ].sort()
    );
  });
});
```

- [ ] **Step 2: Запустить тест — убедиться, что падает**

Run: `pnpm test -- ipc.test`
Expected: FAIL — `ipc.ts` не существует.

- [ ] **Step 3: Написать `src/shared/ipc.ts`**

```ts
export const IPC_CHANNELS = {
  getContacts: 'phonebook:getContacts',
  getSettings: 'phonebook:getSettings',
  saveSettings: 'phonebook:saveSettings',
  pickSourceFile: 'phonebook:pickSourceFile',
  reimport: 'phonebook:reimport',
  tryHotkey: 'phonebook:tryHotkey',
  getSetupMode: 'phonebook:getSetupMode',
  hide: 'phonebook:hide',
  contactsChanged: 'phonebook:contactsChanged',
  focusAndSelect: 'phonebook:focusAndSelect',
} as const;

export type ImportResult =
  | { ok: true; fileName: string; sourcePath: string; contactCount: number }
  | { ok: false; error: string };

export type SaveResult = { ok: true } | { ok: false; error: string };

export type SetupMode = 'first-run' | 'settings';
```

- [ ] **Step 4: Запустить тест — убедиться, что проходит**

Run: `pnpm test -- ipc.test`
Expected: PASS, 3 passed.

Контракт моста объявляется явно в `src/shared/phonebook-api.ts`, а не выводится
через `typeof api` из preload. Иначе renderer'у пришлось бы тянуть `preload.ts`
в свою программу ради типа `window.phonebook`, вместе с ним — `electron`, а
`electron.d.ts` содержит `/// <reference types="node" />`, который возвращает
все глобалы Node независимо от `"types": []`. Тогда случайный `process.*` в
коде renderer'а компилятор бы пропустил — ровно тот дефект, что уронил Task 1.
Побочная польза: `const api: PhonebookApi = {...}` в preload проверяется на
соответствие контракту, чего `typeof api` не мог по построению.

Preload собирается esbuild'ом в один самодостаточный файл, а не остаётся
результатом обычной компиляции `tsc`. По умолчанию Electron запускает preload в
песочнице, где `require` ограничен небольшим списком модулей Electron: обычный
`require('../shared/ipc')` там молча не срабатывает, и `window.phonebook`
оказывается undefined во всём приложении. Собранный preload не требует ничего
извне, поэтому песочница остаётся включённой — отключать её ради одного импорта
значило бы понизить изоляцию всех окон навсегда ради недостающего шага сборки.

- [ ] **Step 5: Написать `src/preload/preload.ts`**

```ts
import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc';
import type { Contact } from '../shared/contact';
import type { Settings } from '../shared/settings';
import type { ImportResult, SaveResult, SetupMode } from '../shared/ipc';

const api = {
  getContacts: (): Promise<Contact[]> => ipcRenderer.invoke(IPC_CHANNELS.getContacts),
  getSettings: (): Promise<Settings> => ipcRenderer.invoke(IPC_CHANNELS.getSettings),
  saveSettings: (settings: Settings): Promise<SaveResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.saveSettings, settings),
  pickSourceFile: (): Promise<ImportResult> => ipcRenderer.invoke(IPC_CHANNELS.pickSourceFile),
  reimport: (): Promise<ImportResult> => ipcRenderer.invoke(IPC_CHANNELS.reimport),
  tryHotkey: (accelerator: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.tryHotkey, accelerator),
  getSetupMode: (): Promise<SetupMode> => ipcRenderer.invoke(IPC_CHANNELS.getSetupMode),
  hide: (): void => {
    ipcRenderer.send(IPC_CHANNELS.hide);
  },
  onContactsChanged: (cb: (contacts: Contact[]) => void): void => {
    ipcRenderer.on(IPC_CHANNELS.contactsChanged, (_event, contacts: Contact[]) => cb(contacts));
  },
  onFocusAndSelect: (cb: () => void): void => {
    ipcRenderer.on(IPC_CHANNELS.focusAndSelect, () => cb());
  },
};

export type PhonebookApi = typeof api;

contextBridge.exposeInMainWorld('phonebook', api);
```

- [ ] **Step 6: Написать `src/preload/phonebook-api.d.ts`**

```ts
import type { PhonebookApi } from './preload';

declare global {
  interface Window {
    phonebook: PhonebookApi;
  }
}

export {};
```

- [ ] **Step 7: Проверить типы**

Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 8: Commit**

```bash
git add src/shared/ipc.ts src/shared/ipc.test.ts src/preload
git commit -m "feat: add IPC contract and contextBridge preload"
```

---

### Task 3: HotkeyService

**Files:**
- Create: `src/main/hotkey-service.ts`
- Test: `src/main/hotkey-service.test.ts`

**Interfaces:**
- Consumes: ничего из предыдущих задач.
- Produces: `HotkeyService` class с конструктором `(shortcuts: ShortcutApi)` и методами `apply(accelerator: string, handler: () => void): boolean`, `test(accelerator: string): boolean`, `release(): void`, геттером `current: string | null`; тип `ShortcutApi { register(acc, cb): boolean; unregister(acc): void; isRegistered(acc): boolean }`. Task 4 и Task 6 передают сюда `electron.globalShortcut`.

- [ ] **Step 1: Написать падающие тесты**

```ts
import { describe, it, expect, vi } from 'vitest';
import { HotkeyService, type ShortcutApi } from './hotkey-service';

function fakeShortcuts(options: { taken?: string[] } = {}): ShortcutApi & { registered: Set<string> } {
  const taken = new Set(options.taken ?? []);
  const registered = new Set<string>();
  return {
    registered,
    register(accelerator: string): boolean {
      if (taken.has(accelerator)) return false;
      registered.add(accelerator);
      return true;
    },
    unregister(accelerator: string): void {
      registered.delete(accelerator);
    },
    isRegistered(accelerator: string): boolean {
      return registered.has(accelerator);
    },
  };
}

describe('HotkeyService.test', () => {
  it('returns true and leaves nothing registered for an available accelerator', () => {
    const shortcuts = fakeShortcuts();
    const service = new HotkeyService(shortcuts);
    expect(service.test('Ctrl+Shift+Space')).toBe(true);
    expect(shortcuts.registered.size).toBe(0);
  });

  it('returns false for an accelerator the system refuses', () => {
    const shortcuts = fakeShortcuts({ taken: ['Ctrl+Shift+Space'] });
    const service = new HotkeyService(shortcuts);
    expect(service.test('Ctrl+Shift+Space')).toBe(false);
  });

  it('does not disturb the currently applied hotkey while probing another', () => {
    const shortcuts = fakeShortcuts();
    const service = new HotkeyService(shortcuts);
    service.apply('Ctrl+Shift+Space', () => {});
    service.test('Ctrl+Alt+P');
    expect(shortcuts.registered.has('Ctrl+Shift+Space')).toBe(true);
    expect(service.current).toBe('Ctrl+Shift+Space');
  });
});

describe('HotkeyService.apply', () => {
  it('registers the accelerator and reports success', () => {
    const shortcuts = fakeShortcuts();
    const service = new HotkeyService(shortcuts);
    expect(service.apply('Ctrl+Shift+Space', () => {})).toBe(true);
    expect(service.current).toBe('Ctrl+Shift+Space');
  });

  it('invokes the handler when the shortcut fires', () => {
    const handler = vi.fn();
    const callbacks = new Map<string, () => void>();
    const shortcuts: ShortcutApi = {
      register: (accelerator, cb) => {
        callbacks.set(accelerator, cb);
        return true;
      },
      unregister: (accelerator) => {
        callbacks.delete(accelerator);
      },
      isRegistered: (accelerator) => callbacks.has(accelerator),
    };
    new HotkeyService(shortcuts).apply('Ctrl+Shift+Space', handler);
    callbacks.get('Ctrl+Shift+Space')!();
    expect(handler).toHaveBeenCalledOnce();
  });

  it('unregisters the previous accelerator when a new one is applied', () => {
    const shortcuts = fakeShortcuts();
    const service = new HotkeyService(shortcuts);
    service.apply('Ctrl+Shift+Space', () => {});
    service.apply('Ctrl+Alt+P', () => {});
    expect(shortcuts.registered.has('Ctrl+Shift+Space')).toBe(false);
    expect(shortcuts.registered.has('Ctrl+Alt+P')).toBe(true);
  });

  it('restores the previous accelerator when the new one fails to register', () => {
    const shortcuts = fakeShortcuts({ taken: ['Ctrl+Alt+P'] });
    const service = new HotkeyService(shortcuts);
    service.apply('Ctrl+Shift+Space', () => {});
    expect(service.apply('Ctrl+Alt+P', () => {})).toBe(false);
    expect(shortcuts.registered.has('Ctrl+Shift+Space')).toBe(true);
    expect(service.current).toBe('Ctrl+Shift+Space');
  });

  it('reports failure and leaves current null when the first apply fails', () => {
    const shortcuts = fakeShortcuts({ taken: ['Ctrl+Shift+Space'] });
    const service = new HotkeyService(shortcuts);
    expect(service.apply('Ctrl+Shift+Space', () => {})).toBe(false);
    expect(service.current).toBeNull();
  });
});

describe('HotkeyService.release', () => {
  it('unregisters the current accelerator', () => {
    const shortcuts = fakeShortcuts();
    const service = new HotkeyService(shortcuts);
    service.apply('Ctrl+Shift+Space', () => {});
    service.release();
    expect(shortcuts.registered.size).toBe(0);
    expect(service.current).toBeNull();
  });
});
```

- [ ] **Step 2: Запустить тесты — убедиться, что падают**

Run: `pnpm test -- hotkey-service.test`
Expected: FAIL — `hotkey-service.ts` не существует.

- [ ] **Step 3: Реализовать `HotkeyService`**

```ts
export interface ShortcutApi {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
  isRegistered(accelerator: string): boolean;
}

export class HotkeyService {
  private applied: string | null = null;
  private handler: (() => void) | null = null;

  constructor(private readonly shortcuts: ShortcutApi) {}

  get current(): string | null {
    return this.applied;
  }

  test(accelerator: string): boolean {
    if (accelerator === this.applied) {
      return true;
    }
    const ok = this.shortcuts.register(accelerator, () => {});
    if (ok) {
      this.shortcuts.unregister(accelerator);
    }
    return ok;
  }

  apply(accelerator: string, handler: () => void): boolean {
    const previous = this.applied;
    const previousHandler = this.handler;

    if (previous !== null) {
      this.shortcuts.unregister(previous);
      this.applied = null;
      this.handler = null;
    }

    if (this.shortcuts.register(accelerator, handler)) {
      this.applied = accelerator;
      this.handler = handler;
      return true;
    }

    if (previous !== null && previousHandler !== null) {
      if (this.shortcuts.register(previous, previousHandler)) {
        this.applied = previous;
        this.handler = previousHandler;
      }
    }
    return false;
  }

  release(): void {
    if (this.applied !== null) {
      this.shortcuts.unregister(this.applied);
      this.applied = null;
      this.handler = null;
    }
  }
}
```

- [ ] **Step 4: Запустить тесты — убедиться, что проходят**

Run: `pnpm test -- hotkey-service.test`
Expected: PASS, все 9 тестов зелёные.

- [ ] **Step 5: Commit**

```bash
git add src/main/hotkey-service.ts src/main/hotkey-service.test.ts
git commit -m "feat: add HotkeyService with non-destructive probing"
```

---

### Task 4: Окна — PopupWindow и SetupWindow

**Files:**
- Create: `src/main/popup-window.ts`
- Create: `src/main/setup-window.ts`
- Modify: `src/main/main.ts`
- Test: `e2e/app.spec.ts` (модифицируется в Task 12; здесь проверка ручная через `pnpm start`)

**Interfaces:**
- Consumes: `IPC_CHANNELS` (Task 2).
- Produces: `PopupWindow` class — `show(): void`, `hide(): void`, `readonly browserWindow: BrowserWindow`; `SetupWindow` class — `open(mode: SetupMode): void`, `close(): void`, `readonly isOpen: boolean`, `readonly browserWindow: BrowserWindow | null`. Используются в Task 5–7.

- [ ] **Step 1: Написать `src/main/popup-window.ts`**

```ts
import { BrowserWindow, screen } from 'electron';
import { join } from 'path';
import { IPC_CHANNELS } from '../shared/ipc';

const PRELOAD = join(__dirname, '..', 'preload', 'preload.js');
const RENDERER_INDEX = join(__dirname, '..', 'renderer', 'browser', 'index.html');

const WIDTH = 620;
const HEIGHT = 420;

export class PopupWindow {
  readonly browserWindow: BrowserWindow;

  constructor(private readonly hideOnBlur: boolean) {
    this.browserWindow = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
      show: false,
      frame: false,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false },
    });

    this.browserWindow.loadFile(RENDERER_INDEX, { hash: '/search' });

    if (this.hideOnBlur) {
      this.browserWindow.on('blur', () => this.hide());
    }
  }

  show(): void {
    this.centerOnActiveScreen();
    this.browserWindow.show();
    this.browserWindow.focus();
    this.sendFocusAndSelect();
  }

  private sendFocusAndSelect(): void {
    const { webContents } = this.browserWindow;
    // Первый вызов может прийти раньше, чем страница загрузилась: тогда
    // сообщение потерялось бы молча и поле ввода осталось бы без фокуса.
    if (webContents.isLoading()) {
      webContents.once('did-finish-load', () => {
        webContents.send(IPC_CHANNELS.focusAndSelect);
      });
      return;
    }
    webContents.send(IPC_CHANNELS.focusAndSelect);
  }

  hide(): void {
    if (this.browserWindow.isVisible()) {
      this.browserWindow.hide();
    }
  }

  private centerOnActiveScreen(): void {
    const cursor = screen.getCursorScreenPoint();
    const { workArea } = screen.getDisplayNearestPoint(cursor);
    const x = Math.round(workArea.x + (workArea.width - WIDTH) / 2);
    const y = Math.round(workArea.y + (workArea.height - HEIGHT) / 2);
    this.browserWindow.setBounds({ x, y, width: WIDTH, height: HEIGHT });
  }
}
```

- [ ] **Step 2: Написать `src/main/setup-window.ts`**

```ts
import { BrowserWindow } from 'electron';
import { join } from 'path';
import type { SetupMode } from '../shared/ipc';

const PRELOAD = join(__dirname, '..', 'preload', 'preload.js');
const RENDERER_INDEX = join(__dirname, '..', 'renderer', 'browser', 'index.html');

export class SetupWindow {
  private window: BrowserWindow | null = null;
  private mode: SetupMode = 'settings';

  get isOpen(): boolean {
    return this.window !== null;
  }

  get browserWindow(): BrowserWindow | null {
    return this.window;
  }

  get currentMode(): SetupMode {
    return this.mode;
  }

  open(mode: SetupMode): void {
    this.mode = mode;
    if (this.window) {
      this.window.focus();
      return;
    }

    this.window = new BrowserWindow({
      width: 520,
      height: 420,
      show: true,
      resizable: false,
      title: 'Адресная книга — настройки',
      webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false },
    });

    this.window.loadFile(RENDERER_INDEX, { hash: '/setup' });
    this.window.on('closed', () => {
      this.window = null;
    });
  }

  close(): void {
    this.window?.close();
    this.window = null;
  }
}
```

- [ ] **Step 3: Обновить `src/main/main.ts`, чтобы окна использовались**

```ts
import { app } from 'electron';
import { PopupWindow } from './popup-window';
import { SetupWindow } from './setup-window';

const isDev = !app.isPackaged;

app.whenReady().then(() => {
  const popup = new PopupWindow(!isDev);
  const setup = new SetupWindow();
  setup.open('first-run');
  void popup;
});

app.on('window-all-closed', () => {
  // Приложение резидентное: закрытие окон не завершает его.
});
```

- [ ] **Step 4: Проверить сборку и запуск вручную**

Run: `pnpm build`
Expected: сборка успешна.

Run: `pnpm start`
Expected: открывается окно настроек 520×420 с рамкой; панель поиска не видна. Закрыть приложение вручную.

- [ ] **Step 5: Проверить, что smoke-e2e и юниты зелёные**

Run: `pnpm test`
Expected: PASS.

Run: `pnpm e2e`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/main/popup-window.ts src/main/setup-window.ts src/main/main.ts
git commit -m "feat: add PopupWindow and SetupWindow"
```

---

### Task 5: AppContext — сборка зависимостей main-процесса

**Files:**
- Create: `src/main/app-context.ts`
- Test: `src/main/app-context.test.ts`

**Interfaces:**
- Consumes: `ContactRepository`, `SettingsStore`, `HotkeyService` (Task 3), `importContacts`, `Contact`, `Settings`.
- Produces: `AppContext` class с полями `repository`, `settings`, `hotkeys`, `contacts: Contact[]`, методами `initialize(): InitState`, `runImport(sourcePath: string): Promise<ImportResult>`, `onContactsChanged(cb: (contacts: Contact[]) => void): void`; тип `InitState = 'no-cache' | 'corrupt-cache' | 'ready'`. Используется в Task 6 (IPC) и Task 8 (bootstrap).

Конструктор принимает пути и импортёр параметрами, поэтому класс тестируется без Electron:
`new AppContext({ cacheFilePath, settingsFilePath, shortcuts, importer, setAutostart })`.

- [ ] **Step 1: Написать падающие тесты**

```ts
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { AppContext } from './app-context';
import type { Contact } from '../shared/contact';
import type { ShortcutApi } from './hotkey-service';

const DEMO: Contact[] = [
  { id: 'a', fullName: 'Иванов Иван', position: '', division: '', department: '', phones: [] },
];

function shortcuts(): ShortcutApi {
  const registered = new Set<string>();
  return {
    register: (a) => {
      registered.add(a);
      return true;
    },
    unregister: (a) => {
      registered.delete(a);
    },
    isRegistered: (a) => registered.has(a),
  };
}

describe('AppContext', () => {
  let dir: string;

  const makeContext = (importer = async () => DEMO) =>
    new AppContext({
      cacheFilePath: join(dir, 'contacts.json'),
      settingsFilePath: join(dir, 'settings.json'),
      shortcuts: shortcuts(),
      importer,
      setAutostart: () => {},
    });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'phonebook-ctx-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('reports no-cache on a clean profile', () => {
    expect(makeContext().initialize()).toBe('no-cache');
  });

  it('reports corrupt-cache for an unparseable cache file', () => {
    writeFileSync(join(dir, 'contacts.json'), '{not json', 'utf-8');
    expect(makeContext().initialize()).toBe('corrupt-cache');
  });

  it('reports ready and loads contacts when the cache is valid', async () => {
    const seeding = makeContext();
    seeding.initialize();
    await seeding.runImport(join(dir, 'book.xlsx'));

    const context = makeContext();
    expect(context.initialize()).toBe('ready');
    expect(context.contacts).toEqual(DEMO);
  });

  it('persists imported contacts and updates in-memory state', async () => {
    const context = makeContext();
    context.initialize();
    const result = await context.runImport(join(dir, 'book.xlsx'));
    expect(result).toEqual({
      ok: true,
      fileName: 'book.xlsx',
      sourcePath: join(dir, 'book.xlsx'),
      contactCount: 1,
    });
    expect(context.contacts).toEqual(DEMO);
    expect(context.settings.load().sourcePath).toBe(join(dir, 'book.xlsx'));
  });

  it('notifies subscribers after a successful import', async () => {
    const context = makeContext();
    const listener = vi.fn();
    context.initialize();
    context.onContactsChanged(listener);
    await context.runImport(join(dir, 'book.xlsx'));
    expect(listener).toHaveBeenCalledWith(DEMO);
  });

  it('treats an import that yields zero contacts as a failure and keeps the old cache', async () => {
    const context = makeContext();
    context.initialize();
    await context.runImport(join(dir, 'book.xlsx'));

    const emptyImport = await context.runImport(join(dir, 'empty.xlsx'), async () => []);
    expect(emptyImport.ok).toBe(false);
    expect(context.contacts).toEqual(DEMO);
  });

  it('returns an error result when the importer throws', async () => {
    const context = makeContext(async () => {
      throw new Error('Файл не найден');
    });
    context.initialize();
    const result = await context.runImport(join(dir, 'missing.xlsx'));
    expect(result).toEqual({ ok: false, error: 'Файл не найден' });
  });
});
```

- [ ] **Step 2: Запустить тесты — убедиться, что падают**

Run: `pnpm test -- app-context.test`
Expected: FAIL — `app-context.ts` не существует.

- [ ] **Step 3: Реализовать `AppContext`**

```ts
import { basename } from 'path';
import { ContactRepository } from './contact-repository';
import { SettingsStore, type AutostartSetter } from './settings-store';
import { HotkeyService, type ShortcutApi } from './hotkey-service';
import type { Contact } from '../shared/contact';
import type { ImportResult } from '../shared/ipc';

export type InitState = 'no-cache' | 'corrupt-cache' | 'ready';

export type Importer = (path: string) => Promise<Contact[]>;

export interface AppContextOptions {
  cacheFilePath: string;
  settingsFilePath: string;
  shortcuts: ShortcutApi;
  importer: Importer;
  setAutostart?: AutostartSetter;
}

export class AppContext {
  readonly repository: ContactRepository;
  readonly settings: SettingsStore;
  readonly hotkeys: HotkeyService;

  private loadedContacts: Contact[] = [];
  private listeners: ((contacts: Contact[]) => void)[] = [];

  constructor(private readonly options: AppContextOptions) {
    this.repository = new ContactRepository(options.cacheFilePath);
    this.settings = new SettingsStore(options.settingsFilePath, options.setAutostart);
    this.hotkeys = new HotkeyService(options.shortcuts);
  }

  get contacts(): Contact[] {
    return this.loadedContacts;
  }

  initialize(): InitState {
    const result = this.repository.load();
    if (result.status === 'ok') {
      this.loadedContacts = result.contacts;
      return 'ready';
    }
    return result.status === 'empty' ? 'no-cache' : 'corrupt-cache';
  }

  onContactsChanged(cb: (contacts: Contact[]) => void): void {
    this.listeners.push(cb);
  }

  async runImport(sourcePath: string, importer?: Importer): Promise<ImportResult> {
    const run = importer ?? this.options.importer;
    let imported: Contact[];
    try {
      imported = await run(sourcePath);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }

    if (imported.length === 0) {
      return { ok: false, error: 'В файле не найдено ни одного контакта' };
    }

    // Настройки пишутся раньше кэша. При обратном порядке сбой записи настроек
    // оставлял бы в кэше УЖЕ новые контакты, и следующий initialize() молча
    // подхватил бы импорт, о провале которого пользователю сообщили. Сейчас
    // худший исход — sourcePath новой книги при старых контактах: на перезапуске
    // видна прежняя книга, а экран настроек предлагает переимпорт.
    try {
      const current = this.settings.load();
      this.settings.save({ ...current, sourcePath });
      this.repository.save(imported, sourcePath);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }

    this.loadedContacts = imported;

    for (const listener of this.listeners) {
      listener(imported);
    }

    return {
      ok: true,
      fileName: basename(sourcePath),
      sourcePath,
      contactCount: imported.length,
    };
  }
}
```

- [ ] **Step 4: Запустить тесты — убедиться, что проходят**

Run: `pnpm test -- app-context.test`
Expected: PASS, все 7 тестов зелёные.

- [ ] **Step 5: Commit**

```bash
git add src/main/app-context.ts src/main/app-context.test.ts
git commit -m "feat: add AppContext wiring repository, settings and importer"
```

---

### Task 6: IPC-обработчики

**Files:**
- Create: `src/main/ipc-handlers.ts`
- Modify: `src/main/main.ts`

**Interfaces:**
- Consumes: `IPC_CHANNELS`, `ImportResult`, `SaveResult`, `SetupMode` (Task 2); `AppContext` (Task 5); `PopupWindow`, `SetupWindow` (Task 4).
- Produces: `registerIpcHandlers(deps: IpcDeps): void`, тип `IpcDeps { context: AppContext; popup: PopupWindow; setup: SetupWindow; onHotkeyPressed: () => void; setupMode: () => SetupMode }`. Вызывается из Task 8 (bootstrap).

- [ ] **Step 1: Написать `src/main/ipc-handlers.ts`**

```ts
import { dialog, ipcMain, BrowserWindow } from 'electron';
import { IPC_CHANNELS, type ImportResult, type SaveResult, type SetupMode } from '../shared/ipc';
import type { Settings } from '../shared/settings';
import type { AppContext } from './app-context';
import type { PopupWindow } from './popup-window';
import type { SetupWindow } from './setup-window';

export interface IpcDeps {
  context: AppContext;
  popup: PopupWindow;
  setup: SetupWindow;
  onHotkeyPressed: () => void;
  setupMode: () => SetupMode;
}

export function registerIpcHandlers(deps: IpcDeps): void {
  const { context, popup, setup } = deps;

  ipcMain.handle(IPC_CHANNELS.getContacts, () => context.contacts);

  ipcMain.handle(IPC_CHANNELS.getSettings, () => context.settings.load());

  ipcMain.handle(IPC_CHANNELS.getSetupMode, () => deps.setupMode());

  // см. applySettings ниже

  ipcMain.handle(IPC_CHANNELS.tryHotkey, (_event, accelerator: string) =>
    context.hotkeys.test(accelerator)
  );

  ipcMain.handle(IPC_CHANNELS.pickSourceFile, async (event): Promise<ImportResult> => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    const result = owner
      ? await dialog.showOpenDialog(owner, {
          properties: ['openFile'],
          filters: [{ name: 'Excel', extensions: ['xlsx'] }],
        })
      : await dialog.showOpenDialog({
          properties: ['openFile'],
          filters: [{ name: 'Excel', extensions: ['xlsx'] }],
        });

    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, error: 'Выбор файла отменён' };
    }
    return context.runImport(result.filePaths[0]);
  });

  ipcMain.handle(IPC_CHANNELS.reimport, async (): Promise<ImportResult> => {
    const { sourcePath } = context.settings.load();
    if (sourcePath.length === 0) {
      return { ok: false, error: 'Файл-источник ещё не выбран' };
    }
    return context.runImport(sourcePath);
  });

  ipcMain.on(IPC_CHANNELS.hide, (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (owner === popup.browserWindow) {
      popup.hide();
    } else {
      setup.close();
    }
  });

  context.onContactsChanged((contacts) => {
    popup.browserWindow.webContents.send(IPC_CHANNELS.contactsChanged, contacts);
  });
}
```

Решение о сохранении настроек вынесено из обработчика в чистую функцию: в ней
единственная ветвящаяся логика этого файла, она тестируется с подделками без
запуска Electron, и именно она уронила бы приложение в несогласованное
состояние при отказе диска.

```ts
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
    // Хоткей уже переключён, а на диск ничего не легло. Возвращаем прежнюю
    // комбинацию: иначе живой хоткей разошёлся бы с сохранёнными настройками и
    // после перезапуска молча сменился обратно, без объяснений пользователю.
    if (previousHotkey === null) {
      hotkeys.release();
    } else {
      hotkeys.apply(previousHotkey, onHotkeyPressed);
    }
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  return { ok: true };
}
```

Обработчик становится переходником:

```ts
  ipcMain.handle(IPC_CHANNELS.saveSettings, (_event, settings: Settings): SaveResult =>
    applySettings(context.hotkeys, context.settings, settings, deps.onHotkeyPressed)
  );
```

Диалог выбора файла открывается модальным к своему окну — иначе он отберёт фокус и панель спрячется прямо во время выбора.

- [ ] **Step 2: Проверить типы**

Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add src/main/ipc-handlers.ts
git commit -m "feat: add IPC handlers for contacts, settings, import and hotkey probing"
```

---

### Task 7: Трей и уведомления

**Files:**
- Create: `src/main/tray-menu.ts`
- Create: `src/main/assets/tray-icon.png` (16×16 PNG, генерируется скриптом ниже)

**Interfaces:**
- Consumes: `AppContext` (Task 5), `PopupWindow`, `SetupWindow` (Task 4).
- Produces: `TrayMenu` class с конструктором `(deps: TrayDeps)` и методами `notify(title: string, body: string): void`, `destroy(): void`; тип `TrayDeps { onShowSearch(): void; onOpenSettings(): void; onReimport(): void }`. Используется в Task 8.

- [ ] **Step 1: Сгенерировать иконку трея**

Base64 из литерала брать нельзя: выдуманная строка даёт файл с верным
заголовком PNG и битым IDAT, `Tray` на нём падает, а `file`-подобные проверки
рапортуют «валидный PNG», потому что смотрят только сигнатуру. Иконка
собирается кодом и проверяется распаковкой.

```bash
node -e "
const fs=require('fs'),zlib=require('zlib');
const S=16, px=Buffer.alloc(S*S*4,0);
const set=(x,y,r,g,b,a)=>{const i=(y*S+x)*4;px[i]=r;px[i+1]=g;px[i+2]=b;px[i+3]=a;};
for(let y=1;y<15;y++)for(let x=1;x<15;x++){
  const corner=(x<=2&&y<=2)||(x>=13&&y<=2)||(x<=2&&y>=13)||(x>=13&&y>=13);
  if(corner) continue;
  set(x,y,45,55,72,255);
}
for(let y=2;y<14;y++) set(3,y,120,144,196,255), set(4,y,120,144,196,255);
for(const y of [4,7,10]) for(let x=6;x<12;x++) set(x,y,226,232,240,255);
const raw=Buffer.alloc(S*(S*4+1));
for(let y=0;y<S;y++){ raw[y*(S*4+1)]=0; px.copy(raw, y*(S*4+1)+1, y*S*4, (y+1)*S*4); }
const idat=zlib.deflateSync(raw,{level:9});
const t=[];for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}
const crc=buf=>{let c=0xFFFFFFFF;for(const b of buf)c=t[(c^b)&0xFF]^(c>>>8);return (c^0xFFFFFFFF)>>>0;};
const chunk=(type,data)=>{const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const td=Buffer.concat([Buffer.from(type,'ascii'),data]);const c=Buffer.alloc(4);c.writeUInt32BE(crc(td));return Buffer.concat([len,td,c]);};
const ihdr=Buffer.alloc(13); ihdr.writeUInt32BE(S,0); ihdr.writeUInt32BE(S,4); ihdr[8]=8; ihdr[9]=6;
fs.mkdirSync('src/main/assets',{recursive:true});
fs.writeFileSync('src/main/assets/tray-icon.png',Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',ihdr),chunk('IDAT',idat),chunk('IEND',Buffer.alloc(0))]));
"
```

- [ ] **Step 1a: Проверить, что PNG действительно читается**

```bash
node -e "
const fs=require('fs'),zlib=require('zlib');
const b=fs.readFileSync('src/main/assets/tray-icon.png');
let o=8, idat=[];
while(o<b.length){
  const len=b.readUInt32BE(o), type=b.slice(o+4,o+8).toString('ascii');
  if(type==='IDAT') idat.push(b.slice(o+8,o+8+len));
  o+=12+len; if(type==='IEND') break;
}
if(zlib.inflateSync(Buffer.concat(idat)).length!==16*(16*4+1)) throw new Error('битый PNG');
console.log('иконка валидна');
"
```

Expected: `иконка валидна`.

- [ ] **Step 2: Добавить копирование ассетов в сборку main**

Установить утилиту копирования и обновить скрипт `build:main` в `package.json`:

```bash
pnpm add -D cpy-cli esbuild
```

```json
{
  "scripts": {
    "build:main": "tsc -p tsconfig.main.json && esbuild src/preload/preload.ts --bundle --platform=node --format=cjs --external:electron --outfile=dist/preload/preload.js && cpy \"src/main/assets/**\" dist/main/assets --flat"
  }
}
```

- [ ] **Step 3: Написать `src/main/tray-menu.ts`**

```ts
import { app, Menu, Notification, Tray } from 'electron';
import { join } from 'path';

const ICON_PATH = join(__dirname, 'assets', 'tray-icon.png');

export interface TrayDeps {
  onShowSearch(): void;
  onOpenSettings(): void;
  onReimport(): void;
}

export class TrayMenu {
  private readonly tray: Tray;

  constructor(deps: TrayDeps) {
    this.tray = new Tray(ICON_PATH);
    this.tray.setToolTip('Адресная книга');
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Показать поиск', click: () => deps.onShowSearch() },
        { label: 'Настройки', click: () => deps.onOpenSettings() },
        { label: 'Переимпортировать', click: () => deps.onReimport() },
        { type: 'separator' },
        { label: 'Выход', click: () => app.quit() },
      ])
    );
    this.tray.on('click', () => deps.onShowSearch());
  }

  notify(title: string, body: string): void {
    if (Notification.isSupported()) {
      new Notification({ title, body }).show();
    }
  }

  destroy(): void {
    this.tray.destroy();
  }
}
```

- [ ] **Step 4: Проверить сборку**

Run: `pnpm build`
Expected: сборка успешна, `dist/main/assets/tray-icon.png` существует.

- [ ] **Step 5: Commit**

```bash
git add src/main/tray-menu.ts src/main/assets package.json
git commit -m "feat: add tray menu with search, settings, reimport and quit"
```

---

### Task 8: Bootstrap — порядок старта и краевые случаи

**Files:**
- Modify: `src/main/main.ts`

**Interfaces:**
- Consumes: `AppContext` (Task 5), `registerIpcHandlers` (Task 6), `PopupWindow`/`SetupWindow` (Task 4), `TrayMenu` (Task 7), `importContacts` (план ядра).
- Produces: тестовый хук `globalThis.__phonebookTest = { showPopup(): void }`, включаемый переменной окружения `PHONEBOOK_E2E=1` — используется e2e-тестами в Task 12.

- [ ] **Step 1: Переписать `src/main/main.ts` целиком**

```ts
import { app, globalShortcut } from 'electron';
import { join } from 'path';
import { AppContext } from './app-context';
import { registerIpcHandlers } from './ipc-handlers';
import { PopupWindow } from './popup-window';
import { SetupWindow } from './setup-window';
import { TrayMenu } from './tray-menu';
import { importContacts } from './excel-importer';
import type { SetupMode } from '../shared/ipc';

const isDev = !app.isPackaged;
const isE2E = process.env.PHONEBOOK_E2E === '1';

// Заполняется внутри whenReady: обработчик second-instance регистрируется
// раньше, чем существуют окна.
let showSearchRef: (() => void) | null = null;

// app.quit() асинхронен и НЕ отменяет событие ready: без раннего выхода второй
// экземпляр успевал пройти весь bootstrap — открыть свои окна, тронуть те же
// contacts.json и settings.json и попытаться занять уже занятый им же хоткей,
// после чего сообщить пользователю, что комбинация недоступна.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  bootstrap();
}

function bootstrap(): void {
app.whenReady().then(() => {
  const userData = app.getPath('userData');

  const context = new AppContext({
    cacheFilePath: join(userData, 'contacts.json'),
    settingsFilePath: join(userData, 'settings.json'),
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
  let setupMode: SetupMode = initState === 'ready' ? 'settings' : 'first-run';

  const showSearch = () => popup.show();
  showSearchRef = showSearch;
  const openSettings = (mode: SetupMode) => {
    setupMode = mode;
    setup.open(mode);
  };

  const tray = new TrayMenu({
    onShowSearch: showSearch,
    onOpenSettings: () => openSettings('settings'),
    onReimport: async () => {
      const { sourcePath } = context.settings.load();
      if (sourcePath.length === 0) {
        openSettings('settings');
        return;
      }
      const result = await context.runImport(sourcePath);
      tray.notify(
        'Адресная книга',
        result.ok
          ? `Импортировано контактов: ${result.contactCount}`
          : `Импорт не удался: ${result.error}`
      );
    },
  });

  registerIpcHandlers({
    context,
    popup,
    setup,
    onHotkeyPressed: showSearch,
    setupMode: () => setupMode,
  });

  if (initState === 'ready') {
    const settings = context.settings.load();
    const registered = context.hotkeys.apply(settings.hotkey, showSearch);
    if (!registered) {
      tray.notify(
        'Адресная книга',
        `Комбинация ${settings.hotkey} занята. Назначьте другую в настройках.`
      );
      openSettings('settings');
    }
  } else {
    if (initState === 'corrupt-cache') {
      tray.notify(
        'Адресная книга',
        'Кэш контактов повреждён и сохранён рядом как .bak. Выберите файл заново.'
      );
    }
    openSettings('first-run');
  }

  if (isE2E) {
    (globalThis as Record<string, unknown>).__phonebookTest = { showPopup: showSearch };
  }
});

app.on('second-instance', () => {
  // Повторный запуск с ярлыка — это просьба показать приложение. Без реакции
  // пользователь решил бы, что запуск не сработал: главного окна у нас нет.
  showSearchRef?.();
});

app.on('window-all-closed', () => {
  // Приложение резидентное: закрытие окон его не завершает.
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
}
```

Неудачная регистрация хоткея — это же условие, по которому определяется Wayland: приложение остаётся рабочим через трей, а окно настроек сообщает, что комбинацию нужно назначить средствами окружения (текст добавляется в Task 11).

- [ ] **Step 2: Проверить сборку и запуск**

Run: `pnpm build`
Expected: сборка успешна.

Run: `pnpm start`
Expected: на чистом профиле открывается окно первого запуска, в трее есть иконка с меню из четырёх пунктов. Закрыть приложение через трей → «Выход».

- [ ] **Step 3: Проверить, что юнит-тесты зелёные**

Run: `pnpm test`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/main/main.ts
git commit -m "feat: wire app bootstrap with startup edge cases and tray"
```

---

### Task 9: Renderer — ContactStore и логика навигации фокусом

**Files:**
- Create: `src/renderer/app/contact-store.ts`
- Create: `src/renderer/app/focus-navigation.ts`
- Test: `src/renderer/app/contact-store.test.ts`
- Test: `src/renderer/app/focus-navigation.test.ts`

**Interfaces:**
- Consumes: `Contact` (`src/shared/contact.ts`), `RankedContact` (`search.service.ts`).
- Produces: `ContactStore` class — конструктор `(api: ContactSource)`, методы `load(): Promise<void>`, `get contacts(): Contact[]`, `subscribe(cb: (contacts: Contact[]) => void): void`; тип `ContactSource { getContacts(): Promise<Contact[]>; onContactsChanged(cb: (contacts: Contact[]) => void): void }`. Плюс чистые функции `nextFocusIndex(current: number, direction: 1 | -1, total: number): number` и `retainFocusIndex(previousId: string | null, results: RankedContact[]): number`. Используются в Task 10.

- [ ] **Step 1: Написать падающие тесты `focus-navigation.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { nextFocusIndex, retainFocusIndex } from './focus-navigation';
import type { RankedContact } from '../search/search.service';

const ranked = (ids: string[]): RankedContact[] =>
  ids.map((id) => ({
    contact: { id, fullName: id, position: '', division: '', department: '', phones: [] },
    score: 0,
    matches: [],
  }));

describe('nextFocusIndex', () => {
  it('moves down within bounds', () => {
    expect(nextFocusIndex(0, 1, 5)).toBe(1);
  });

  it('moves up within bounds', () => {
    expect(nextFocusIndex(3, -1, 5)).toBe(2);
  });

  it('stops at the last item instead of wrapping', () => {
    expect(nextFocusIndex(4, 1, 5)).toBe(4);
  });

  it('stops at the first item instead of wrapping', () => {
    expect(nextFocusIndex(0, -1, 5)).toBe(0);
  });

  it('returns -1 for an empty list', () => {
    expect(nextFocusIndex(0, 1, 0)).toBe(-1);
  });
});

describe('retainFocusIndex', () => {
  it('keeps focus on the same contact id after results change', () => {
    expect(retainFocusIndex('b', ranked(['a', 'b', 'c']))).toBe(1);
  });

  it('falls back to the first result when the id is gone', () => {
    expect(retainFocusIndex('z', ranked(['a', 'b']))).toBe(0);
  });

  it('falls back to the first result when no previous id is known', () => {
    expect(retainFocusIndex(null, ranked(['a', 'b']))).toBe(0);
  });

  it('returns -1 when there are no results', () => {
    expect(retainFocusIndex('a', [])).toBe(-1);
  });
});
```

- [ ] **Step 2: Запустить тесты — убедиться, что падают**

Run: `pnpm test -- focus-navigation.test`
Expected: FAIL — `focus-navigation.ts` не существует.

- [ ] **Step 3: Реализовать `focus-navigation.ts`**

```ts
import type { RankedContact } from '../search/search.service';

export function nextFocusIndex(current: number, direction: 1 | -1, total: number): number {
  if (total === 0) {
    return -1;
  }
  const next = current + direction;
  if (next < 0) return 0;
  if (next > total - 1) return total - 1;
  return next;
}

export function retainFocusIndex(previousId: string | null, results: RankedContact[]): number {
  if (results.length === 0) {
    return -1;
  }
  if (previousId === null) {
    return 0;
  }
  const index = results.findIndex((r) => r.contact.id === previousId);
  return index === -1 ? 0 : index;
}
```

- [ ] **Step 4: Запустить тесты — убедиться, что проходят**

Run: `pnpm test -- focus-navigation.test`
Expected: PASS, 9 passed.

- [ ] **Step 5: Написать падающие тесты `contact-store.test.ts`**

```ts
import { describe, it, expect, vi } from 'vitest';
import { ContactStore, type ContactSource } from './contact-store';
import type { Contact } from '../../shared/contact';

const A: Contact[] = [
  { id: 'a', fullName: 'Иванов Иван', position: '', division: '', department: '', phones: [] },
];
const B: Contact[] = [
  { id: 'b', fullName: 'Петров Пётр', position: '', division: '', department: '', phones: [] },
];

function source(initial: Contact[]): ContactSource & { fire(contacts: Contact[]): void } {
  let handler: ((contacts: Contact[]) => void) | null = null;
  return {
    getContacts: async () => initial,
    onContactsChanged: (cb) => {
      handler = cb;
    },
    fire: (contacts) => handler?.(contacts),
  };
}

describe('ContactStore', () => {
  it('starts empty before load', () => {
    expect(new ContactStore(source(A)).contacts).toEqual([]);
  });

  it('holds contacts after load', async () => {
    const store = new ContactStore(source(A));
    await store.load();
    expect(store.contacts).toEqual(A);
  });

  it('fetches contacts exactly once on repeated loads', async () => {
    const src = source(A);
    const spy = vi.spyOn(src, 'getContacts');
    const store = new ContactStore(src);
    await store.load();
    await store.load();
    expect(spy).toHaveBeenCalledOnce();
  });

  it('replaces contacts when the main process reports a change', async () => {
    const src = source(A);
    const store = new ContactStore(src);
    await store.load();
    src.fire(B);
    expect(store.contacts).toEqual(B);
  });

  it('notifies subscribers when contacts change', async () => {
    const src = source(A);
    const store = new ContactStore(src);
    const listener = vi.fn();
    await store.load();
    store.subscribe(listener);
    src.fire(B);
    expect(listener).toHaveBeenCalledWith(B);
  });
});
```

- [ ] **Step 6: Запустить тесты — убедиться, что падают**

Run: `pnpm test -- contact-store.test`
Expected: FAIL — `contact-store.ts` не существует.

- [ ] **Step 7: Реализовать `contact-store.ts`**

```ts
import type { Contact } from '../../shared/contact';

export interface ContactSource {
  getContacts(): Promise<Contact[]>;
  onContactsChanged(cb: (contacts: Contact[]) => void): void;
}

export class ContactStore {
  private loaded = false;
  private receivedPush = false;
  private items: Contact[] = [];
  private listeners: ((contacts: Contact[]) => void)[] = [];

  constructor(private readonly source: ContactSource) {
    this.source.onContactsChanged((contacts) => {
      this.receivedPush = true;
      this.items = contacts;
      for (const listener of this.listeners) {
        listener(contacts);
      }
    });
  }

  get contacts(): Contact[] {
    return this.items;
  }

  async load(): Promise<void> {
    if (this.loaded) {
      return;
    }
    this.loaded = true;
    const fetched = await this.source.getContacts();

    // Реимпорт мог случиться, пока начальная загрузка была в полёте. Тогда
    // подписчики уже получили свежие контакты, и присвоение затёрло бы их
    // старым снимком — молча, без повторного уведомления.
    if (!this.receivedPush) {
      this.items = fetched;
    }
  }

  subscribe(cb: (contacts: Contact[]) => void): void {
    this.listeners.push(cb);
  }
}
```

- [ ] **Step 8: Запустить тесты — убедиться, что проходят**

Run: `pnpm test -- contact-store.test`
Expected: PASS, 5 passed.

- [ ] **Step 9: Commit**

```bash
git add src/renderer/app/contact-store.ts src/renderer/app/contact-store.test.ts src/renderer/app/focus-navigation.ts src/renderer/app/focus-navigation.test.ts
git commit -m "feat: add ContactStore and focus navigation logic"
```

---

### Task 10: Панель поиска — компонент

**Files:**
- Create: `src/renderer/app/highlight.component.ts`
- Create: `src/renderer/app/search-panel.component.ts`
- Create: `src/renderer/app/search-panel.component.html`
- Create: `src/renderer/app/search-panel.component.css`
- Modify: `src/renderer/main.ts`
- Modify: `src/renderer/app/app.component.ts`

**Interfaces:**
- Consumes: `search`, `RankedContact` (`search.service.ts`), `ContactStore`, `nextFocusIndex`, `retainFocusIndex` (Task 9), `window.phonebook` (Task 2).
- Produces: маршрут `/search`, DOM-контракт для e2e (Task 12): `[data-testid="search-input"]`, `[data-testid="result-row"]`, `[data-testid="result-row"].focused`, `[data-testid="row-phones"]`, `[data-testid="empty-state"]`, `[data-testid="highlight"]`.

- [ ] **Step 1: Написать `src/renderer/app/search-panel.component.ts`**

```ts
import {
  Component,
  ElementRef,
  Injector,
  ViewChild,
  afterNextRender,
  computed,
  inject,
  signal,
  OnInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ContactStore } from './contact-store';
import { HighlightComponent } from './highlight.component';
import { nextFocusIndex, retainFocusIndex } from './focus-navigation';
import { search, type FieldMatch, type RankedContact } from '../search/search.service';

const PAGE_SIZE = 50;

@Component({
  selector: 'app-search-panel',
  standalone: true,
  imports: [CommonModule, HighlightComponent],
  templateUrl: './search-panel.component.html',
  styleUrl: './search-panel.component.css',
})
export class SearchPanelComponent implements OnInit {
  @ViewChild('queryInput') queryInput!: ElementRef<HTMLInputElement>;
  @ViewChild('resultList') resultList!: ElementRef<HTMLElement>;

  private readonly injector = inject(Injector);
  private readonly store = new ContactStore(window.phonebook);
  private textSelected = false;

  readonly query = signal('');
  readonly results = signal<RankedContact[]>([]);
  readonly focusedIndex = signal(-1);
  readonly renderLimit = signal(PAGE_SIZE);

  readonly visibleResults = computed(() => this.results().slice(0, this.renderLimit()));

  async ngOnInit(): Promise<void> {
    await this.store.load();
    this.store.subscribe(() => this.rerunQuery(true));
    this.rerunQuery(false);

    window.phonebook.onFocusAndSelect(() => this.focusAndSelect());

    // Первый показ окна происходит раньше, чем этот обработчик подписался:
    // сообщение из main до нас не доходит, поэтому фокусируемся сами.
    this.focusAndSelect();
  }

  onQueryInput(value: string): void {
    this.query.set(value);
    this.textSelected = false;
    this.rerunQuery(false);
  }

  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      window.phonebook.hide();
      return;
    }

    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }

    event.preventDefault();

    if (this.textSelected) {
      this.textSelected = false;
      const input = this.queryInput.nativeElement;
      const end = input.value.length;
      input.setSelectionRange(end, end);
    }

    const direction = event.key === 'ArrowDown' ? 1 : -1;
    const next = nextFocusIndex(this.focusedIndex(), direction, this.results().length);
    this.focusedIndex.set(next);
    this.ensureRendered(next);
    // afterNextRender, а не queueMicrotask: под zone.js обход микрозадач
    // происходит ДО тика обнаружения изменений, поэтому прокрутка смотрела бы на
    // предыдущий кадр. Ровно на том нажатии, что переходит границу отрисованной
    // порции, нужной строки в DOM ещё нет — и её бы не прокрутили.
    afterNextRender(() => this.scrollFocusedIntoView(), { injector: this.injector });
  }

  rangesFor(result: RankedContact, field: FieldMatch['field']): FieldMatch[] {
    return result.matches.filter((match) => match.field === field);
  }

  onRowClick(index: number): void {
    this.focusedIndex.set(index);
  }

  onListScroll(event: Event): void {
    const el = event.target as HTMLElement;
    const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 100;
    if (nearBottom && this.renderLimit() < this.results().length) {
      this.renderLimit.set(this.renderLimit() + PAGE_SIZE);
    }
  }

  private focusAndSelect(): void {
    const input = this.queryInput?.nativeElement;
    if (!input) return;
    input.focus();
    input.select();
    this.textSelected = true;
  }

  private rerunQuery(retainFocus: boolean): void {
    const previousId = retainFocus ? (this.results()[this.focusedIndex()]?.contact.id ?? null) : null;
    const results = search(this.store.contacts, this.query());
    this.results.set(results);
    this.renderLimit.set(PAGE_SIZE);
    const index = retainFocus ? retainFocusIndex(previousId, results) : results.length > 0 ? 0 : -1;
    this.focusedIndex.set(index);
    this.ensureRendered(index);
  }

  private ensureRendered(index: number): void {
    if (index >= this.renderLimit()) {
      this.renderLimit.set(Math.ceil((index + 1) / PAGE_SIZE) * PAGE_SIZE);
    }
  }

  private scrollFocusedIntoView(): void {
    const list = this.resultList?.nativeElement;
    const focused = list?.querySelector('.focused');
    focused?.scrollIntoView({ block: 'nearest' });
  }
}
```


- [ ] **Step 2a: Написать `src/renderer/app/highlight.component.ts`**

`SearchService` отдаёт позиции совпадений — они существуют ровно ради подсветки,
и без потребителя ветка ядра отдаёт протестированную возможность, которой
продукт не пользуется. Компонент режет строку на куски по диапазонам; диапазоны
приходят уже склеенными и отсортированными по `start`, вложенных среди них нет.

```ts
import { Component, Input, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';

interface Piece {
  text: string;
  hit: boolean;
}

@Component({
  selector: 'app-highlight',
  standalone: true,
  imports: [CommonModule],
  template: `@for (piece of pieces(); track $index) {
    @if (piece.hit) {
      <mark data-testid="highlight">{{ piece.text }}</mark>
    } @else {
      {{ piece.text }}
    }
  }`,
  styles: [`mark { background: #ffe58f; color: inherit; }`],
})
export class HighlightComponent {
  private readonly textValue = signal('');
  private readonly rangeValues = signal<{ start: number; end: number }[]>([]);

  @Input({ required: true }) set text(value: string) {
    this.textValue.set(value);
  }

  @Input() set ranges(value: { start: number; end: number }[]) {
    this.rangeValues.set(value);
  }

  readonly pieces = computed<Piece[]>(() => {
    const text = this.textValue();
    const ranges = [...this.rangeValues()].sort((a, b) => a.start - b.start);
    const pieces: Piece[] = [];
    let cursor = 0;

    for (const range of ranges) {
      const start = Math.max(cursor, Math.min(range.start, text.length));
      const end = Math.max(start, Math.min(range.end, text.length));
      if (start > cursor) {
        pieces.push({ text: text.slice(cursor, start), hit: false });
      }
      if (end > start) {
        pieces.push({ text: text.slice(start, end), hit: true });
      }
      cursor = end;
    }

    if (cursor < text.length) {
      pieces.push({ text: text.slice(cursor), hit: false });
    }
    return pieces;
  });
}
```

Позиции — индексы в **исходной** строке поля: `SearchService.matchTier`
специально нормализует поле без схлопывания пробелов, чтобы длина не менялась.
Резать нормализованный текст здесь нельзя.

- [ ] **Step 2: Написать `src/renderer/app/search-panel.component.html`**

```html
<div class="panel">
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

  <div #resultList class="results" (scroll)="onListScroll($event)">
    @for (result of visibleResults(); track result.contact.id; let i = $index) {
      <div
        data-testid="result-row"
        class="row"
        [class.focused]="i === focusedIndex()"
        (click)="onRowClick(i)"
      >
        <div class="name">
          <app-highlight [text]="result.contact.fullName" [ranges]="rangesFor(result, 'fullName')" />
        </div>
        <div class="position">
          <app-highlight [text]="result.contact.position" [ranges]="rangesFor(result, 'position')" />
        </div>

        @if (i === focusedIndex()) {
          <div class="org">
            <app-highlight [text]="result.contact.division" [ranges]="rangesFor(result, 'division')" />
            ·
            <app-highlight [text]="result.contact.department" [ranges]="rangesFor(result, 'department')" />
          </div>
          <div data-testid="row-phones" class="phones">
            @for (phone of result.contact.phones; track phone.number) {
              <div class="phone"><span class="label">{{ phone.label }}</span> {{ phone.number }}</div>
            }
          </div>
        } @else {
          <div class="org-inline">
            <app-highlight [text]="result.contact.division" [ranges]="rangesFor(result, 'division')" />
            ·
            <app-highlight [text]="result.contact.department" [ranges]="rangesFor(result, 'department')" />
          </div>
        }
      </div>
    }

    @if (results().length === 0) {
      <div data-testid="empty-state" class="empty">Ничего не найдено</div>
    }
  </div>
</div>
```

- [ ] **Step 3: Написать `src/renderer/app/search-panel.component.css`**

```css
:host {
  display: block;
  height: 100vh;
}

.panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  font-family: system-ui, sans-serif;
  background: #ffffff;
  border: 1px solid #d0d0d0;
  border-radius: 8px;
  overflow: hidden;
}

.query {
  border: none;
  border-bottom: 1px solid #e0e0e0;
  padding: 14px 16px;
  font-size: 18px;
  outline: none;
}

.results {
  flex: 1;
  overflow-y: auto;
}

.row {
  padding: 8px 16px;
  border-bottom: 1px solid #f0f0f0;
  cursor: default;
}

.row.focused {
  background: #eef4ff;
}

.name {
  font-weight: 600;
}

.position,
.org,
.org-inline {
  color: #666;
  font-size: 13px;
}

.phones {
  margin-top: 6px;
}

.phone {
  font-size: 14px;
}

.label {
  color: #888;
  margin-right: 6px;
}

.empty {
  padding: 24px 16px;
  color: #888;
  text-align: center;
}
```

- [ ] **Step 4: Перевести `src/renderer/app/app.component.ts` на роутер**

```ts
import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  template: '<router-outlet></router-outlet>',
})
export class AppComponent {}
```

Заглушка из Task 1 (`<p data-testid="app-shell">`) уходит вместе с проверяющим её smoke-тестом: e2e-набор Task 12 покрывает то же самое содержательнее.

- [ ] **Step 5: Подключить маршрут в `src/renderer/main.ts`**

```ts
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, withHashLocation, type Routes } from '@angular/router';
import { AppComponent } from './app/app.component';
import { SearchPanelComponent } from './app/search-panel.component';

const routes: Routes = [
  { path: 'search', component: SearchPanelComponent },
  { path: '**', redirectTo: 'search' },
];

bootstrapApplication(AppComponent, {
  providers: [provideRouter(routes, withHashLocation())],
}).catch((err) => console.error(err));
```

- [ ] **Step 6: Проверить сборку и работу вручную**

Run: `pnpm build`
Expected: сборка успешна.

Run: `pnpm start`
Expected: через трей «Показать поиск» открывается панель; при пустом запросе видна вся демо-книга по алфавиту; набор фильтрует список; стрелки двигают фокус, раскрытый контакт показывает телефоны; `Escape` скрывает окно.

- [ ] **Step 7: Проверить, что юнит-тесты зелёные**

Run: `pnpm test`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src/renderer/app/app.component.ts src/renderer/app/highlight.component.ts src/renderer/app/search-panel.component.ts src/renderer/app/search-panel.component.html src/renderer/app/search-panel.component.css src/renderer/main.ts
git commit -m "feat: add floating search panel component"
```

---

### Task 11: Экран первого запуска и настроек

**Files:**
- Create: `src/renderer/app/hotkey-capture.component.ts`
- Create: `src/renderer/app/setup-form.component.ts`
- Create: `src/renderer/app/setup-form.component.html`
- Create: `src/renderer/app/setup-form.component.css`
- Modify: `src/renderer/main.ts`

**Interfaces:**
- Consumes: `window.phonebook` (Task 2), `Settings`.

Renderer НЕ импортирует значения по умолчанию из `src/shared/settings.ts`: они зависят от платформы, а `process` в renderer'е не существует (`contextIsolation` включён, `nodeIntegration` выключен). Начальные значения приходят из `getSettings()` по IPC — main их и вычисляет.
- Produces: маршрут `/setup`, DOM-контракт для e2e (Task 12): `[data-testid="setup-form"]`, `[data-testid="pick-file"]`, `[data-testid="file-status"]`, `[data-testid="hotkey-capture"]`, `[data-testid="autostart"]`, `[data-testid="reimport"]`, `[data-testid="done"]`, `[data-testid="setup-error"]`.

- [ ] **Step 1: Написать `src/renderer/app/hotkey-capture.component.ts`**

```ts
import { Component, EventEmitter, Input, Output, signal } from '@angular/core';

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta']);

@Component({
  selector: 'app-hotkey-capture',
  standalone: true,
  template: `
    <button
      data-testid="hotkey-capture"
      type="button"
      class="capture"
      [class.recording]="recording()"
      (click)="startRecording()"
      (keydown)="onKeyDown($event)"
    >
      {{ recording() ? 'Нажмите сочетание…' : (value || 'Не назначено') }}
    </button>
    @if (error()) {
      <div class="error">{{ error() }}</div>
    }
  `,
  styles: [
    `.capture { padding: 8px 12px; font-size: 14px; min-width: 220px; }
     .capture.recording { border-color: #4a7dff; }
     .error { color: #c62828; font-size: 13px; margin-top: 4px; }`,
  ],
})
export class HotkeyCaptureComponent {
  @Input() value = '';
  @Output() valueChange = new EventEmitter<string>();

  readonly recording = signal(false);
  readonly error = signal('');

  startRecording(): void {
    this.recording.set(true);
    this.error.set('');
  }

  async onKeyDown(event: KeyboardEvent): Promise<void> {
    if (!this.recording()) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();

    if (event.key === 'Escape') {
      this.recording.set(false);
      return;
    }
    if (MODIFIER_KEYS.has(event.key)) {
      return;
    }

    const accelerator = buildAccelerator(event);

    let available: boolean;
    try {
      available = await window.phonebook.tryHotkey(accelerator);
    } catch {
      // globalShortcut бросает на неразобранной комбинации. Без перехвата поле
      // навсегда осталось бы в режиме записи, без объяснения происходящего.
      this.recording.set(false);
      this.error.set(`Комбинация ${accelerator} не распознана`);
      return;
    }
    this.recording.set(false);

    if (!available) {
      this.error.set(`Комбинация ${accelerator} недоступна — она занята системой или недоступна в этом окружении`);
      return;
    }

    this.error.set('');
    this.value = accelerator;
    this.valueChange.emit(accelerator);
  }
}

export function buildAccelerator(event: KeyboardEvent): string {
  const parts: string[] = [];
  if (event.ctrlKey) parts.push('Ctrl');
  // Meta, а не Cmd: Electron понимает Meta на всех трёх платформах, а Cmd
  // осмыслен только на macOS и на Windows молча отбрасывается — тогда
  // зарегистрировалась бы комбинация уже той, что показана пользователю.
  if (event.metaKey) parts.push('Meta');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(normalizeKey(event));
  return parts.join('+');
}

// Словарь Electron не совпадает с event.key: стрелки у него Up/Down/Left/Right.
// Без перевода в accelerator уезжало бы ArrowUp, которое globalShortcut не
// разбирает.
const KEY_ALIASES: Record<string, string> = {
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Enter: 'Return',
  ' ': 'Space',
};

function normalizeKey(event: KeyboardEvent): string {
  if (event.code === 'Space') return 'Space';
  if (event.code.startsWith('Key')) return event.code.slice(3);
  if (event.code.startsWith('Digit')) return event.code.slice(5);
  const alias = KEY_ALIASES[event.key];
  if (alias) return alias;
  return event.key.length === 1 ? event.key.toUpperCase() : event.key;
}
```

- [ ] **Step 2: Написать `src/renderer/app/setup-form.component.ts`**

```ts
import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HotkeyCaptureComponent } from './hotkey-capture.component';
import type { SetupMode } from '../../shared/ipc';

@Component({
  selector: 'app-setup-form',
  standalone: true,
  imports: [CommonModule, HotkeyCaptureComponent],
  templateUrl: './setup-form.component.html',
  styleUrl: './setup-form.component.css',
})
export class SetupFormComponent implements OnInit {
  readonly mode = signal<SetupMode>('first-run');
  // Пустые начальные значения, а не значения по умолчанию из shared:
  // настоящие приезжают из getSettings() в ngOnInit, а до этого кнопка
  // «Готово» и так заблокирована пустым хоткеем.
  readonly hotkey = signal('');
  readonly autostart = signal(true);
  readonly sourcePath = signal('');
  readonly fileStatus = signal('');
  readonly error = signal('');

  readonly canSubmit = computed(() => this.sourcePath().length > 0 && this.hotkey().length > 0);

  async ngOnInit(): Promise<void> {
    this.mode.set(await window.phonebook.getSetupMode());
    const settings = await window.phonebook.getSettings();
    this.hotkey.set(settings.hotkey);
    this.autostart.set(settings.autostart);
    this.sourcePath.set(settings.sourcePath);
    if (settings.sourcePath.length > 0) {
      const contacts = await window.phonebook.getContacts();
      this.fileStatus.set(`${fileNameOf(settings.sourcePath)} — контактов: ${contacts.length}`);
    }
  }

  async pickFile(): Promise<void> {
    const result = await window.phonebook.pickSourceFile();
    if (!result.ok) {
      this.error.set(result.error);
      return;
    }
    this.error.set('');
    this.sourcePath.set(result.sourcePath);
    this.fileStatus.set(`${result.fileName} — контактов: ${result.contactCount}`);
  }

  async reimport(): Promise<void> {
    const result = await window.phonebook.reimport();
    if (!result.ok) {
      this.error.set(result.error);
      return;
    }
    this.error.set('');
    this.fileStatus.set(`${result.fileName} — контактов: ${result.contactCount}`);
  }

  onHotkeyChange(accelerator: string): void {
    this.hotkey.set(accelerator);
  }

  onAutostartChange(checked: boolean): void {
    this.autostart.set(checked);
  }

  async submit(): Promise<void> {
    const result = await window.phonebook.saveSettings({
      hotkey: this.hotkey(),
      autostart: this.autostart(),
      sourcePath: this.sourcePath(),
    });
    if (!result.ok) {
      this.error.set(result.error);
      return;
    }
    window.phonebook.hide();
  }
}

function fileNameOf(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1];
}
```

- [ ] **Step 3: Написать `src/renderer/app/setup-form.component.html`**

```html
<form data-testid="setup-form" class="setup" (submit)="$event.preventDefault(); submit()">
  @if (mode() === 'first-run') {
    <p class="intro">
      Приложение живёт в трее и открывается горячей клавишей. Выберите файл с контактами и
      назначьте комбинацию.
    </p>
  }

  <label class="field">
    <span class="label">Файл с контактами</span>
    <span class="row">
      <button data-testid="pick-file" type="button" (click)="pickFile()">Выбрать файл…</button>
      @if (mode() === 'settings' && sourcePath()) {
        <button data-testid="reimport" type="button" (click)="reimport()">Переимпортировать</button>
      }
    </span>
    <span data-testid="file-status" class="status">{{ fileStatus() || 'Файл не выбран' }}</span>
  </label>

  <label class="field">
    <span class="label">Горячая клавиша</span>
    <app-hotkey-capture [value]="hotkey()" (valueChange)="onHotkeyChange($event)" />
  </label>

  <label class="field checkbox">
    <input
      data-testid="autostart"
      type="checkbox"
      [checked]="autostart()"
      (change)="onAutostartChange($any($event.target).checked)"
    />
    <span>Запускать при входе в систему</span>
  </label>

  @if (error()) {
    <div data-testid="setup-error" class="error">{{ error() }}</div>
  }

  <button data-testid="done" type="submit" class="done" [disabled]="!canSubmit()">Готово</button>
</form>
```

- [ ] **Step 4: Написать `src/renderer/app/setup-form.component.css`**

```css
:host {
  display: block;
  font-family: system-ui, sans-serif;
}

.setup {
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 20px;
}

.intro {
  margin: 0;
  color: #555;
  font-size: 13px;
  line-height: 1.5;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field.checkbox {
  flex-direction: row;
  align-items: center;
  gap: 8px;
}

.label {
  font-weight: 600;
  font-size: 13px;
}

.row {
  display: flex;
  gap: 8px;
}

.status {
  color: #666;
  font-size: 13px;
}

.error {
  color: #c62828;
  font-size: 13px;
}

.done {
  align-self: flex-end;
  padding: 8px 20px;
}

.done:disabled {
  opacity: 0.5;
}
```

- [ ] **Step 5: Добавить маршрут в `src/renderer/main.ts`**

```ts
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, withHashLocation, type Routes } from '@angular/router';
import { AppComponent } from './app/app.component';
import { SearchPanelComponent } from './app/search-panel.component';
import { SetupFormComponent } from './app/setup-form.component';

const routes: Routes = [
  { path: 'search', component: SearchPanelComponent },
  { path: 'setup', component: SetupFormComponent },
  { path: '**', redirectTo: 'search' },
];

bootstrapApplication(AppComponent, {
  providers: [provideRouter(routes, withHashLocation())],
}).catch((err) => console.error(err));
```

- [ ] **Step 6: Показать напоминание о хоткее после «Готово»**

В `src/main/ipc-handlers.ts` расширить `IpcDeps` полем `notify: (title: string, body: string) => void` и вызвать его в успешной ветке `saveSettings`:

```ts
    context.settings.save(settings);
    deps.notify('Адресная книга', `Поиск открывается по ${settings.hotkey}`);
    setup.close();
    return { ok: true };
```

В `src/main/main.ts` передать `notify: (title, body) => tray.notify(title, body)` в `registerIpcHandlers`.

- [ ] **Step 7: Проверить сборку и работу вручную**

Run: `pnpm build`
Expected: сборка успешна.

Run: `pnpm start`
Expected: на чистом профиле открывается экран первого запуска; «Готово» неактивна до выбора файла; после выбора `.xlsx` показывается имя файла и число контактов; захват хоткея принимает сочетание и отклоняет занятое; по «Готово» окно закрывается и всплывает уведомление с комбинацией.

- [ ] **Step 8: Проверить, что юнит-тесты зелёные**

Run: `pnpm test`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/renderer/app/hotkey-capture.component.ts src/renderer/app/setup-form.component.ts src/renderer/app/setup-form.component.html src/renderer/app/setup-form.component.css src/renderer/main.ts src/main/ipc-handlers.ts src/main/main.ts
git commit -m "feat: add first-run and settings screen with live hotkey capture"
```

---

### Task 12: E2E-сценарии

**Files:**
- Create: `e2e/fixtures.ts`
- Modify: `e2e/app.spec.ts`

**Interfaces:**
- Consumes: тестовый хук `globalThis.__phonebookTest.showPopup` (Task 8), DOM-контракты Task 10 и Task 11.
- Produces: набор из 7 сценариев спецификации.

- [ ] **Step 1: Написать `e2e/fixtures.ts`**

```ts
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
```

- [ ] **Step 2: Написать падающие сценарии в `e2e/app.spec.ts`**

```ts
import { test, expect } from '@playwright/test';
import { launchApp, showPopup } from './fixtures';

test('opens the first-run screen when no cache exists', async () => {
  const { app } = await launchApp({ seedCache: false });
  const window = await app.firstWindow();
  await expect(window.getByTestId('setup-form')).toBeVisible();
  await expect(window.getByTestId('done')).toBeDisabled();
  await app.close();
});

test('shows no visible window on startup when a cache exists', async () => {
  const { app } = await launchApp({ seedCache: true });
  const window = await app.firstWindow();
  const visible = await window.evaluate(() => document.visibilityState);
  expect(visible).toBe('hidden');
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
  await expect
    .poll(async () => window.evaluate(() => document.visibilityState))
    .toBe('hidden');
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
  await window.getByTestId('search-input').press('в');
  await expect(window.getByTestId('search-input')).toHaveValue('ив');
  await app.close();
});
```

- [ ] **Step 3: Запустить e2e**

Run: `pnpm e2e`
Expected: PASS, 7 passed.

Если сценарий «no visible window» нестабилен из-за того, что `firstWindow()` ждёт появления окна — окно панели создаётся скрытым, но существует, поэтому `firstWindow()` его возвращает; проверка идёт по `document.visibilityState`, а не по факту существования окна.

### Поправки к этому блоку, найденные при выполнении

Приведённый выше код тестов **не работает как написан** — при выполнении он
детерминированно валил 4 сценария из 7. Дефекты в самих тестах, не в приложении.
В репозитории лежит исправленная версия; здесь причины, чтобы их не воспроизвели.

- **`app.firstWindow()` не возвращает окно настроек.** Окна отдаются в порядке
  создания, а bootstrap всегда создаёт `PopupWindow` раньше `SetupWindow`, так
  что в сценарии первого запуска приходит скрытая панель. Нужен помощник,
  опрашивающий `app.windows()` в поиске окна, реально содержащего нужный
  `data-testid`.
- **`document.visibilityState` не годится как признак скрытого окна.** Под
  подключённым Playwright/CDP Chromium подавляет троттлинг видимости для
  отлаживаемой цели, и после `Escape` состояние остаётся `visible`, хотя окно
  скрыто. Отдельно: окно, созданное скрытым и ни разу не показанное, тоже не
  отражается. Достоверный признак — `BrowserWindow.isVisible()`, спрошенный у
  main-процесса. Помощник обязан дождаться `app.firstWindow()` перед опросом:
  иначе `app.evaluate()` выполнится до `whenReady`, список окон будет пуст, и
  проверка «ничего не видно» пройдёт впустую.
- **`.press('в')` — не тот API.** `press` принимает только именованные клавиши и
  бросает на кириллическом символе; нужен `pressSequentially`.
- **Уборка должна быть безусловной.** `app.close()` последней строкой теста
  оставляет живой процесс Electron и временный каталог при любом падении
  ассерта — то есть ровно тогда, когда это происходит. Закрытие приложения и
  удаление каталога делаются в `afterEach`.

- [ ] **Step 4: Commit**

```bash
git add e2e/fixtures.ts e2e/app.spec.ts
git commit -m "test: add e2e coverage for startup, panel, keyboard and hiding"
```

---

### Task 13: Упаковка через electron-builder

**Files:**
- Create: `electron-builder.yml`
- Modify: `package.json`

**Interfaces:**
- Consumes: `dist/` — результат `pnpm build`.
- Produces: команда `pnpm package` — собирает установщик для текущей платформы в `release/`.

- [ ] **Step 1: Установить electron-builder**

```bash
pnpm add -D electron-builder
```

- [ ] **Step 2: Создать `electron-builder.yml`**

```yaml
appId: com.example.phonebook
productName: Адресная книга
directories:
  output: release
files:
  - dist/**/*
  - package.json
  # electron-builder сам докладывает в пакет все production-зависимости. Здесь
  # они не нужны ни одной: main обходится встроенными модулями Node и electron,
  # preload собран esbuild'ом в один файл, renderer собран Angular'ом. Без
  # этого исключения в asar уезжает весь @angular со всеми локалями и картами
  # исходников — тысячи файлов, которые приложение никогда не открывает.
  - '!node_modules/**/*'
win:
  target:
    - nsis
    - portable
linux:
  target:
    - AppImage
    - deb
  category: Utility
mac:
  target:
    - dmg
  category: public.app-category.productivity
```

- [ ] **Step 3: Добавить скрипты в `package.json`**

```json
{
  "scripts": {
    "package": "pnpm build && electron-builder --config electron-builder.yml",
    "package:all": "pnpm build && electron-builder --config electron-builder.yml -wlm"
  }
}
```

`package:all` требует хоста, способного собирать под все три платформы; на Windows реально доступна только `pnpm package`.

- [ ] **Step 4: Добавить `release/` в `.gitignore`**

Дописать в `.gitignore`:

```
release/
```

- [ ] **Step 5: Собрать пакет для текущей платформы**

Run: `pnpm package`
Expected: в `release/` появляется установщик (на Windows — NSIS `.exe` и portable `.exe`).

- [ ] **Step 6: Финальная проверка всего**

Run: `pnpm test`
Expected: PASS — все юнит-тесты обоих планов.

Run: `pnpm typecheck`
Expected: no errors.

Run: `pnpm e2e`
Expected: PASS — 7 сценариев.

- [ ] **Step 7: Commit**

```bash
git add electron-builder.yml package.json .gitignore
git commit -m "build: add electron-builder packaging for Windows, Linux and macOS"
```

---

## Self-Review Notes

- **Покрытие спеки:** архитектура main/preload/renderer (Task 1–6, 9–11); PopupWindow с `alwaysOnTop`, центрированием по активному экрану, скрытием по Escape и blur (Task 4, 10); SetupWindow и оба режима экрана (Task 4, 11); HotkeyService с временной пробной регистрацией и откатом при неудаче (Task 3, 6); TrayMenu из четырёх пунктов и уведомления (Task 7); порядок старта и все краевые случаи спеки — нет кэша, битый кэш, занятый хоткей, Wayland, реимпорт при скрытом окне, импорт без контактов, модальный диалог выбора файла (Task 5, 6, 8); поиск с фокусом на первом результате, стрелки при курсоре в поле ввода, снятие выделения первым нажатием стрелки, порционная отрисовка по 50, клик по строке (Task 10); экран настроек с захватом хоткея и переимпортом (Task 11); все 7 e2e-сценариев спеки (Task 12); сборка Angular CLI + tsc и упаковка electron-builder под три платформы (Task 1, 13).
- **Плейсхолдеры:** отсутствуют — весь код приведён целиком.
- **Согласованность типов:** `IPC_CHANNELS`/`ImportResult`/`SaveResult`/`SetupMode` (Task 2) используются одинаково в Task 6, 8, 11; `AppContext.runImport` возвращает `ImportResult` того же вида, что ждёт `setup-form.component.ts`; `ShortcutApi` (Task 3) совместим по сигнатурам с `electron.globalShortcut`, который передаётся в Task 8; `ContactSource` (Task 9) — подмножество `PhonebookApi`, поэтому `new ContactStore(window.phonebook)` типизируется без приведения.
- **Осознанное отступление от буквы спеки:** к списку методов моста добавлены `reimport()` и `getSetupMode()` — первый нужен кнопке «Переимпортировать» в окне настроек, второй отличает вводный текст первого запуска от обычных настроек. Обе кнопки описаны в спеке, но соответствующих методов в перечне моста не было.

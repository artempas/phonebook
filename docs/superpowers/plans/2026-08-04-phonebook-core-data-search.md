# Адресная книга — ядро данных и поиска — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Реализовать слой данных и поиска приложения «Адресная книга» — типы, репозиторий кэша контактов, хранилище настроек, заглушку Excel-импортёра и сервис поиска — как чистый TypeScript, полностью покрытый юнит-тестами и не зависящий от Electron/Angular.

**Architecture:** Каждый модуль получает пути к файлам и внешние побочные эффекты (например применение автозапуска) через параметры конструктора, а не импортирует `electron` напрямую. Это позволяет тестировать всё через Vitest без запуска Electron. Слой Electron/Angular (окна, трей, хоткей, IPC, UI) — предмет отдельного плана `2026-08-04-phonebook-electron-shell.md`, который импортирует модули отсюда и подключает их к реальным `app.getPath`, `app.setLoginItemSettings`, `BrowserWindow` и т.д.

**Tech Stack:** TypeScript (strict), Vitest, Node.js `fs`/`path`/`os`, pnpm (`packageManager: pnpm@10.29.3` уже зафиксирован в `package.json`).

## Global Constraints

- До ~2000 контактов — всё держится в памяти, без БД и индексов.
- `id` контакта стабилен между импортами одного и того же источника.
- Обязательное поле контакта — только `fullName`; контакт без него отбрасывается при импорте. Остальные текстовые поля и `phones` могут быть пустыми.
- Номера телефонов хранятся как в источнике, без нормализации.
- Поиск ведётся по ФИО, должности, подразделению, отделу. Номера телефонов в поиске не участвуют.
- Нормализация текста: регистр складывается, `ё` → `е`, повторные пробелы схлопываются.
- Токены запроса — по AND: контакт проходит, только если каждый токен нашёлся хотя бы в одном поле.
- Оценка токена = лучшее совпадение среди полей × вес поля; оценка контакта = сумма оценок токенов; ФИО весит заметно больше должности/подразделения/отдела.
- Пустой запрос отдаёт всю книгу, отсортированную по ФИО.
- `contacts.json` и `settings.json` — раздельные файлы с `schemaVersion` у кэша контактов; битый файл или чужая `schemaVersion` не роняют приложение — файл переименовывается в `.bak`.
- Контракт `ExcelImporter`: `(path: string) => Promise<Contact[]>`. На этом этапе — заглушка: проверяет существование файла и расширение `.xlsx`, возвращает детерминированную фикстуру из нескольких десятков демо-контактов.

---

## File Structure

```
package.json          обновляется: добавляются devDependencies и скрипты
tsconfig.json          создаётся: строгий конфиг для src/**/*.ts
vitest.config.mts       создаётся: конфиг Vitest
src/
  shared/
    contact.ts           интерфейсы Contact, Phone
    settings.ts          интерфейс Settings, DEFAULT_SETTINGS
    settings.test.ts
  main/
    contact-repository.ts       ContactRepository — чтение/запись contacts.json
    contact-repository.test.ts
    settings-store.ts           SettingsStore — чтение/запись settings.json
    settings-store.test.ts
    excel-importer.ts           заглушка импортёра + фикстура
    excel-importer.test.ts
  renderer/
    search/
      search.service.ts          normalizeText, tokenize, matchTier, search()
      search.service.test.ts
```

---

### Task 1: Scaffolding и общие типы

**Files:**
- Modify: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.mts`
- Create: `src/shared/contact.ts`
- Create: `src/shared/settings.ts`
- Test: `src/shared/settings.test.ts`

**Interfaces:**
- Produces: `Contact`, `Phone` (`src/shared/contact.ts`), `Settings`, `DEFAULT_SETTINGS` (`src/shared/settings.ts`) — используются во всех последующих задачах этого плана и в плане Electron-обвязки.

`contact.ts` — только объявления типов, без исполняемого кода, поэтому отдельного юнит-теста у него нет: его корректность проверяет `pnpm typecheck` и все задачи, которые им пользуются. Тест в этой задаче есть у `settings.ts`, где есть реальное значение по умолчанию.

- [ ] **Step 1: Установить зависимости**

```bash
pnpm add -D typescript@~6.0.3 vitest @types/node
```

- [ ] **Step 2: Создать `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "lib": ["ES2022"],
    "types": ["node"],
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src/**/*.ts"]
}
```

`nodenext`, а не снятый в TypeScript 7 `moduleResolution: "Node"` и не `bundler`: в `package.json` нет `"type": "module"`, поэтому tsc эмитит CommonJS, а разрешение модулей совпадает с настоящим алгоритмом `require()` Node. `types: ["node"]` нужен для `process.platform`.

- [ ] **Step 3: Создать `vitest.config.mts`**

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
  },
});
```

Расширение `.mts`, а не `.ts`: в `package.json` нет `"type": "module"`, и нативный загрузчик конфигов Vite предупреждает про ESM-синтаксис в файле, который он грузит как CommonJS. Вывод тестов должен быть чистым.

- [ ] **Step 4: Добавить скрипты в `package.json`**

Заменить блок `"scripts"` на:

```json
{
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit"
  }
}
```

- [ ] **Step 5: Написать `src/shared/contact.ts`**

```ts
export interface Phone {
  label: string;
  number: string;
}

export interface Contact {
  id: string;
  fullName: string;
  position: string;
  division: string;
  department: string;
  phones: Phone[];
}
```

- [ ] **Step 6: Написать падающий тест `src/shared/settings.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { DEFAULT_SETTINGS } from './settings';

describe('DEFAULT_SETTINGS', () => {
  it('defaults autostart to true', () => {
    expect(DEFAULT_SETTINGS.autostart).toBe(true);
  });

  it('defaults sourcePath to an empty string', () => {
    expect(DEFAULT_SETTINGS.sourcePath).toBe('');
  });

  it('defaults hotkey to the accelerator matching the host platform', () => {
    const expected = process.platform === 'darwin' ? 'Cmd+Shift+Space' : 'Ctrl+Shift+Space';
    expect(DEFAULT_SETTINGS.hotkey).toBe(expected);
  });
});
```

- [ ] **Step 7: Запустить тест — убедиться, что падает**

Run: `pnpm test -- settings.test`
Expected: FAIL — `settings.ts` не существует.

- [ ] **Step 8: Написать `src/shared/settings.ts`**

```ts
export interface Settings {
  hotkey: string;
  autostart: boolean;
  sourcePath: string;
}

export const DEFAULT_SETTINGS: Settings = {
  hotkey: process.platform === 'darwin' ? 'Cmd+Shift+Space' : 'Ctrl+Shift+Space',
  autostart: true,
  sourcePath: '',
};
```

- [ ] **Step 9: Запустить тесты — убедиться, что проходят**

Run: `pnpm test`
Expected: PASS, 3 passed tests.

- [ ] **Step 10: Проверить типы**

Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 11: Commit**

```bash
git add package.json tsconfig.json vitest.config.mts src/shared pnpm-lock.yaml
git commit -m "chore: scaffold TypeScript + Vitest, add Contact and Settings types"
```

---

### Task 2: SearchService — нормализация и токенизация

**Files:**
- Create: `src/renderer/search/search.service.ts`
- Test: `src/renderer/search/search.service.test.ts`

**Interfaces:**
- Consumes: ничего.
- Produces: `normalizeText(input: string): string`, `tokenize(query: string): string[]` — используются внутри Task 3 и Task 4 этого же файла, и модифицируются, не переносятся.

- [ ] **Step 1: Написать падающие тесты**

```ts
import { describe, it, expect } from 'vitest';
import { normalizeText, tokenize } from './search.service';

describe('normalizeText', () => {
  it('lowercases text', () => {
    expect(normalizeText('ИВАНОВ')).toBe('иванов');
  });

  it('replaces ё with е', () => {
    expect(normalizeText('Королёв')).toBe('королев');
  });

  it('collapses repeated spaces', () => {
    expect(normalizeText('иванов    иван')).toBe('иванов иван');
  });

  it('trims leading and trailing spaces', () => {
    expect(normalizeText('  иванов  ')).toBe('иванов');
  });
});

describe('tokenize', () => {
  it('splits a multi-word query into tokens', () => {
    expect(tokenize('иванов бухг')).toEqual(['иванов', 'бухг']);
  });

  it('returns an empty array for an empty query', () => {
    expect(tokenize('')).toEqual([]);
  });

  it('returns an empty array for a whitespace-only query', () => {
    expect(tokenize('   ')).toEqual([]);
  });

  it('normalizes tokens', () => {
    expect(tokenize('  Королёв   ИВАНОВ  ')).toEqual(['королев', 'иванов']);
  });
});
```

- [ ] **Step 2: Запустить тесты — убедиться, что падают**

Run: `pnpm test -- search.service.test`
Expected: FAIL — `search.service.ts` не существует.

- [ ] **Step 3: Написать минимальную реализацию**

```ts
export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(query: string): string[] {
  const normalized = normalizeText(query);
  return normalized.length === 0 ? [] : normalized.split(' ');
}
```

- [ ] **Step 4: Запустить тесты — убедиться, что проходят**

Run: `pnpm test -- search.service.test`
Expected: PASS, 8 passed tests.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/search/search.service.ts src/renderer/search/search.service.test.ts
git commit -m "feat: add text normalization and tokenization for search"
```

---

### Task 3: SearchService — сопоставление токена с полем (matchTier)

**Files:**
- Modify: `src/renderer/search/search.service.ts`
- Modify: `src/renderer/search/search.service.test.ts`

**Interfaces:**
- Consumes: `normalizeText` (Task 2, не экспортируется наружу как публичный API поиска — используется внутри).
- Produces: `matchTier(token: string, fieldValue: string): FieldMatchResult | null`, `FieldMatchResult { tier: 1 | 2 | 3; start: number; end: number }` — используется в Task 4.

Функция **экспортируется** из модуля и тестируется напрямую: SearchService — модуль с несколькими функциями, а не только `search()`, и отдельный тест на скорер даёт таблицу «токен → уровень совпадения», которую через `search()` пришлось бы восстанавливать косвенно.

- [ ] **Step 1: Дописать падающие тесты в `search.service.test.ts`**

```ts
import { matchTier } from './search.service';

describe('matchTier', () => {
  it('scores tier 3 for a word-start match', () => {
    const result = matchTier('иван', 'Иванов Иван');
    expect(result).toEqual({ tier: 3, start: 0, end: 4 });
  });

  it('scores tier 2 for a substring match not at word start', () => {
    const result = matchTier('ванов', 'Иванов Иван');
    expect(result).toEqual({ tier: 2, start: 1, end: 6 });
  });

  it('scores tier 1 for a letter skipped at the end of the word', () => {
    const result = matchTier('иванв', 'Иванов Иван');
    expect(result).toEqual({ tier: 1, start: 0, end: 6 });
  });

  it('scores tier 1 for a letter skipped in the middle of the word', () => {
    const result = matchTier('ивнов', 'Иванов Иван');
    expect(result).toEqual({ tier: 1, start: 0, end: 6 });
  });

  it('returns null when nothing matches', () => {
    expect(matchTier('петров', 'Иванов Иван')).toBeNull();
  });

  it('does not match a permutation (ивнаов) as a typo', () => {
    expect(matchTier('ивнаов', 'Иванов Иван')).toBeNull();
  });

  it('is case-insensitive and normalizes ё/е', () => {
    expect(matchTier('королев', 'Королёв Пётр')).toEqual({ tier: 3, start: 0, end: 7 });
  });

  it('prefers a word-start match over an earlier substring match', () => {
    // «диван» содержит «иван» внутри слова, «Иванов» начинается с него — побеждает второе.
    const result = matchTier('иван', 'Диван Иванов');
    expect(result).toEqual({ tier: 3, start: 6, end: 10 });
  });
});
```

- [ ] **Step 2: Запустить тесты — убедиться, что падают**

Run: `pnpm test -- search.service.test`
Expected: FAIL — `matchTier` не экспортируется.

- [ ] **Step 3: Реализовать `matchTier`**

Добавить в `search.service.ts`:

```ts
export interface FieldMatchResult {
  tier: 1 | 2 | 3;
  start: number;
  end: number;
}

// Только посимвольные замены, без схлопывания пробелов и без trim: длина
// строки не меняется, поэтому start/end остаются валидными индексами в
// ИСХОДНОМ значении поля — по ним UI подсвечивает совпадение. Заменить это
// на normalizeText нельзя: он меняет длину и сдвинет подсветку.
function fieldNormalize(value: string): string {
  return value.toLowerCase().replace(/ё/g, 'е');
}

function findWordStart(normField: string, needle: string): { start: number; end: number } | null {
  const wordRegex = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = wordRegex.exec(normField))) {
    const word = match[0];
    if (word.startsWith(needle)) {
      return { start: match.index, end: match.index + needle.length };
    }
  }
  return null;
}

export function matchTier(token: string, fieldValue: string): FieldMatchResult | null {
  if (token.length === 0 || fieldValue.length === 0) {
    return null;
  }
  const normField = fieldNormalize(fieldValue);
  const normToken = fieldNormalize(token);

  const wordStart = findWordStart(normField, normToken);
  if (wordStart) {
    return { tier: 3, start: wordStart.start, end: wordStart.end };
  }

  const substringIndex = normField.indexOf(normToken);
  if (substringIndex !== -1) {
    return { tier: 2, start: substringIndex, end: substringIndex + normToken.length };
  }

  if (normToken.length >= 2) {
    const fuzzy = findWordStartWithOneSkip(normField, normToken);
    if (fuzzy) {
      return { tier: 1, start: fuzzy.start, end: fuzzy.end };
    }
  }

  return null;
}
```

Пропущенная буква ищется удалением символа из **слова контакта**, а не из запроса. Удаление из запроса ловило бы пропуск только в хвосте: «иванв» находило «Иванова» лишь потому, что обрезание последней буквы даёт префикс «иван», а «ивнов» с пропуском в середине не находилось бы вовсе. Перестановки («ивнаов») по-прежнему отвергаются: они не получаются из слова удалением одного символа.

`findWordStartWithOneSkip` добавляется рядом с `findWordStart`:

```ts
function findWordStartWithOneSkip(
  normField: string,
  needle: string
): { start: number; end: number } | null {
  const wordRegex = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = wordRegex.exec(normField))) {
    const word = match[0];
    for (let i = 0; i < word.length; i++) {
      const variant = word.slice(0, i) + word.slice(i + 1);
      if (variant.startsWith(needle)) {
        // Совпавшая часть исходного слова на один символ длиннее запроса —
        // пропущенная буква входит в подсветку.
        const matchedLength = Math.min(needle.length + 1, word.length);
        return { start: match.index, end: match.index + matchedLength };
      }
    }
  }
  return null;
}
```

- [ ] **Step 4: Запустить тесты — убедиться, что проходят**

Run: `pnpm test -- search.service.test`
Expected: PASS, все тесты `matchTier` зелёные.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/search/search.service.ts src/renderer/search/search.service.test.ts
git commit -m "feat: add matchTier field-matching scorer for search"
```

---

### Task 4: SearchService — search() с весами полей, AND-фильтром и сортировкой

**Files:**
- Modify: `src/renderer/search/search.service.ts`
- Modify: `src/renderer/search/search.service.test.ts`

**Interfaces:**
- Consumes: `tokenize` (Task 2), `matchTier` (Task 3), `Contact` (`src/shared/contact.ts`, Task 1).
- Produces: `search(contacts: Contact[], query: string): RankedContact[]`, `RankedContact { contact: Contact; score: number; matches: FieldMatch[] }`, `FieldMatch { field: 'fullName' | 'position' | 'division' | 'department'; start: number; end: number }` — это единственный публичный API поиска, который будет использовать `ContactStore`/`SearchPanel` в плане Electron-обвязки.

- [ ] **Step 1: Написать падающие тесты**

```ts
import { search } from './search.service';
import type { Contact } from '../../shared/contact';

const CONTACTS: Contact[] = [
  {
    id: '1',
    fullName: 'Иванов Иван',
    position: 'Бухгалтер',
    division: 'Административная дирекция',
    department: 'Бухгалтерия',
    phones: [],
  },
  {
    id: '2',
    fullName: 'Иванова Мария',
    position: 'Менеджер',
    division: 'Дирекция по продажам',
    department: 'Отдел продаж',
    phones: [],
  },
  {
    id: '3',
    fullName: 'Королёв Пётр',
    position: 'Инженер',
    division: 'Дирекция по разработке',
    department: 'Отдел бэкенда',
    phones: [],
  },
  {
    id: '4',
    fullName: 'Сидоров Алексей',
    position: 'Руководитель отдела',
    division: 'Дирекция по разработке',
    department: 'Иванов', // department назван в честь однофамильца — проверяет вес полей
    phones: [],
  },
];

describe('search — order table', () => {
  it('ranks an exact full-name word-start match above a department-name coincidence', () => {
    const results = search(CONTACTS, 'иванов');
    expect(results[0].contact.id).toBe('1');
  });

  it('finds a contact by surname via ё/е normalization', () => {
    const results = search(CONTACTS, 'королев');
    expect(results.map((r) => r.contact.id)).toEqual(['3']);
  });

  it('matches a multi-token query across different fields (AND semantics)', () => {
    const results = search(CONTACTS, 'иванов бухг');
    expect(results.map((r) => r.contact.id)).toEqual(['1']);
  });

  it('excludes a contact when one token matches no field', () => {
    const results = search(CONTACTS, 'иванов космонавт');
    expect(results).toEqual([]);
  });

  it('weighs fullName above position/division/department', () => {
    // 'иванова' matches contact 2 fullName at tier 3 (weight fullName),
    // while contact 4 only matches via department 'Иванов' at a lower field weight.
    const results = search(CONTACTS, 'иванов');
    const ids = results.map((r) => r.contact.id);
    expect(ids.indexOf('1')).toBeLessThan(ids.indexOf('4'));
  });

  it('returns the whole book sorted by fullName on an empty query', () => {
    const results = search(CONTACTS, '');
    expect(results.map((r) => r.contact.fullName)).toEqual([
      'Иванов Иван',
      'Иванова Мария',
      'Королёв Пётр',
      'Сидоров Алексей',
    ]);
    expect(results.every((r) => r.score === 0)).toBe(true);
  });

  it('returns an empty array for a query with no matches', () => {
    expect(search(CONTACTS, 'несуществующий')).toEqual([]);
  });

  it('exposes match positions for highlighting', () => {
    const results = search(CONTACTS, 'иван');
    const top = results[0];
    expect(top.matches).toEqual([{ field: 'fullName', start: 0, end: 4 }]);
  });
});
```

- [ ] **Step 2: Запустить тесты — убедиться, что падают**

Run: `pnpm test -- search.service.test`
Expected: FAIL — `search` не экспортируется.

- [ ] **Step 3: Реализовать `search()`**

Добавить в `search.service.ts`:

```ts
import type { Contact } from '../../shared/contact';

type SearchableField = 'fullName' | 'position' | 'division' | 'department';

const SEARCHABLE_FIELDS: SearchableField[] = ['fullName', 'position', 'division', 'department'];

const FIELD_WEIGHTS: Record<SearchableField, number> = {
  fullName: 100,
  position: 10,
  division: 5,
  department: 5,
};

export interface FieldMatch {
  field: SearchableField;
  start: number;
  end: number;
}

export interface RankedContact {
  contact: Contact;
  score: number;
  matches: FieldMatch[];
}

export function search(contacts: Contact[], query: string): RankedContact[] {
  const tokens = tokenize(query);

  if (tokens.length === 0) {
    return [...contacts]
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'ru'))
      .map((contact) => ({ contact, score: 0, matches: [] }));
  }

  const ranked: RankedContact[] = [];

  for (const contact of contacts) {
    let totalScore = 0;
    const matches: FieldMatch[] = [];
    let allTokensMatched = true;

    for (const token of tokens) {
      let bestScore = 0;
      let bestMatch: FieldMatch | null = null;

      for (const field of SEARCHABLE_FIELDS) {
        const result = matchTier(token, contact[field]);
        if (!result) continue;
        const score = result.tier * FIELD_WEIGHTS[field];
        if (score > bestScore) {
          bestScore = score;
          bestMatch = { field, start: result.start, end: result.end };
        }
      }

      if (!bestMatch) {
        allTokensMatched = false;
        break;
      }

      totalScore += bestScore;
      matches.push(bestMatch);
    }

    if (allTokensMatched) {
      ranked.push({ contact, score: totalScore, matches });
    }
  }

  ranked.sort(
    (a, b) => b.score - a.score || a.contact.fullName.localeCompare(b.contact.fullName, 'ru')
  );
  return ranked;
}
```

Совпадения разных токенов могут перекрыться в одном поле: по запросу «иванов иван» оба токена цепляются за слово «Иванов», давая вложенные диапазоны `[0,6)` и `[0,4)`. UI не должен получать вложенные интервалы, поэтому перед записью в `RankedContact` они склеиваются:

```ts
function mergeFieldMatches(matches: FieldMatch[]): FieldMatch[] {
  const merged: FieldMatch[] = [];
  const sorted = [...matches].sort((a, b) => a.field.localeCompare(b.field) || a.start - b.start);

  for (const match of sorted) {
    const last = merged[merged.length - 1];
    if (last && last.field === match.field && match.start <= last.end) {
      last.end = Math.max(last.end, match.end);
    } else {
      merged.push({ ...match });
    }
  }
  return merged;
}
```

Вызывается там, где формируется результат: `ranked.push({ contact, score: totalScore, matches: mergeFieldMatches(matches) })`.

Осознанное ограничение: второе вхождение («Иван» на позиции 7) не подсвечивается — токен всегда цепляется за первое подходящее слово. Чтобы каждый токен занимал свой участок, пришлось бы менять сигнатуру `matchTier` и вести учёт занятых диапазонов; для книги на 2000 человек это усложнение ради косметики.

- [ ] **Step 4: Запустить тесты — убедиться, что проходят**

Run: `pnpm test -- search.service.test`
Expected: PASS, все тесты `search` зелёные.

- [ ] **Step 5: Проверить типы**

Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/search/search.service.ts src/renderer/search/search.service.test.ts
git commit -m "feat: implement weighted multi-token search with ranking"
```

---

### Task 5: ContactRepository — чтение и запись кэша контактов

**Files:**
- Create: `src/main/contact-repository.ts`
- Test: `src/main/contact-repository.test.ts`

**Interfaces:**
- Consumes: `Contact` (`src/shared/contact.ts`, Task 1).
- Produces: `ContactRepository` class с методами `load(): LoadCacheResult` и `save(contacts: Contact[], sourcePath: string): void`; `LoadCacheResult = { status: 'empty' } | { status: 'ok'; contacts: Contact[] } | { status: 'corrupt' }`; `CURRENT_SCHEMA_VERSION` — используются планом Electron-обвязки при старте приложения и при переимпорте.

- [ ] **Step 1: Написать падающие тесты**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { ContactRepository, CURRENT_SCHEMA_VERSION } from './contact-repository';
import type { Contact } from '../shared/contact';

const SAMPLE_CONTACTS: Contact[] = [
  {
    id: '1',
    fullName: 'Иванов Иван',
    position: 'Бухгалтер',
    division: 'Административная дирекция',
    department: 'Бухгалтерия',
    phones: [{ label: 'Внутренний', number: '12-34' }],
  },
];

describe('ContactRepository', () => {
  let dir: string;
  let cacheFilePath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'phonebook-repo-'));
    cacheFilePath = join(dir, 'contacts.json');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('reports empty status when the cache file does not exist', () => {
    const repo = new ContactRepository(cacheFilePath);
    expect(repo.load()).toEqual({ status: 'empty' });
  });

  it('round-trips contacts through save and load', () => {
    const repo = new ContactRepository(cacheFilePath);
    repo.save(SAMPLE_CONTACTS, 'C:\\source.xlsx');
    expect(repo.load()).toEqual({ status: 'ok', contacts: SAMPLE_CONTACTS });
  });

  it('writes schemaVersion and sourcePath to the cache file', () => {
    const repo = new ContactRepository(cacheFilePath);
    repo.save(SAMPLE_CONTACTS, 'C:\\source.xlsx');
    const raw = JSON.parse(readFileSync(cacheFilePath, 'utf-8'));
    expect(raw.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(raw.sourcePath).toBe('C:\\source.xlsx');
    expect(typeof raw.importedAt).toBe('string');
  });

  it('quarantines an unparseable cache file to .bak and reports corrupt', () => {
    writeFileSync(cacheFilePath, '{not json', 'utf-8');
    const repo = new ContactRepository(cacheFilePath);
    expect(repo.load()).toEqual({ status: 'corrupt' });
    expect(existsSync(`${cacheFilePath}.bak`)).toBe(true);
    expect(existsSync(cacheFilePath)).toBe(false);
  });

  it('quarantines a cache file with a foreign schemaVersion', () => {
    writeFileSync(
      cacheFilePath,
      JSON.stringify({ schemaVersion: 999, importedAt: '', sourcePath: '', contacts: [] }),
      'utf-8'
    );
    const repo = new ContactRepository(cacheFilePath);
    expect(repo.load()).toEqual({ status: 'corrupt' });
    expect(existsSync(`${cacheFilePath}.bak`)).toBe(true);
  });

  it('overwrites a stale .bak file when quarantining again', () => {
    writeFileSync(`${cacheFilePath}.bak`, 'old backup', 'utf-8');
    writeFileSync(cacheFilePath, '{not json', 'utf-8');
    const repo = new ContactRepository(cacheFilePath);
    repo.load();
    expect(readFileSync(`${cacheFilePath}.bak`, 'utf-8')).toBe('{not json');
  });

  it('creates the parent directory on save if missing', () => {
    const nestedPath = join(dir, 'nested', 'contacts.json');
    const repo = new ContactRepository(nestedPath);
    repo.save(SAMPLE_CONTACTS, 'C:\\source.xlsx');
    expect(existsSync(nestedPath)).toBe(true);
  });
});
```

- [ ] **Step 2: Запустить тесты — убедиться, что падают**

Run: `pnpm test -- contact-repository.test`
Expected: FAIL — `contact-repository.ts` не существует.

- [ ] **Step 3: Реализовать `ContactRepository`**

```ts
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import type { Contact } from '../shared/contact';

export const CURRENT_SCHEMA_VERSION = 1;

interface ContactCache {
  schemaVersion: number;
  importedAt: string;
  sourcePath: string;
  contacts: Contact[];
}

export type LoadCacheResult =
  | { status: 'empty' }
  | { status: 'ok'; contacts: Contact[] }
  | { status: 'corrupt' };

export class ContactRepository {
  constructor(private readonly cacheFilePath: string) {}

  load(): LoadCacheResult {
    if (!existsSync(this.cacheFilePath)) {
      return { status: 'empty' };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(this.cacheFilePath, 'utf-8'));
    } catch {
      this.quarantine();
      return { status: 'corrupt' };
    }

    if (!this.isValidCache(parsed)) {
      this.quarantine();
      return { status: 'corrupt' };
    }

    return { status: 'ok', contacts: parsed.contacts };
  }

  save(contacts: Contact[], sourcePath: string): void {
    const cache: ContactCache = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      importedAt: new Date().toISOString(),
      sourcePath,
      contacts,
    };
    mkdirSync(dirname(this.cacheFilePath), { recursive: true });
    // Пишем через временный файл в той же директории: обрыв записи не должен
    // оставить на месте кэша обрезанный JSON. renameSync атомарен внутри тома
    // и заменяет существующий файл и на Windows, и на POSIX.
    const tempPath = `${this.cacheFilePath}.tmp`;
    writeFileSync(tempPath, JSON.stringify(cache, null, 2), 'utf-8');
    renameSync(tempPath, this.cacheFilePath);
  }

  private isValidCache(value: unknown): value is ContactCache {
    return (
      typeof value === 'object' &&
      value !== null &&
      (value as ContactCache).schemaVersion === CURRENT_SCHEMA_VERSION &&
      Array.isArray((value as ContactCache).contacts)
    );
  }

  private quarantine(): void {
    const bakPath = `${this.cacheFilePath}.bak`;
    try {
      if (existsSync(bakPath)) {
        rmSync(bakPath);
      }
      renameSync(this.cacheFilePath, bakPath);
    } catch {
      // Не удалось отложить битый файл — не повод падать на старте.
      // Кэш всё равно считается непригодным, приложение предложит переимпорт.
    }
  }
}
```

- [ ] **Step 4: Запустить тесты — убедиться, что проходят**

Run: `pnpm test -- contact-repository.test`
Expected: PASS, все тесты `ContactRepository` зелёные.

- [ ] **Step 5: Commit**

```bash
git add src/main/contact-repository.ts src/main/contact-repository.test.ts
git commit -m "feat: add ContactRepository with cache quarantine on corruption"
```

---

### Task 6: SettingsStore — чтение и запись настроек с инжектируемым автозапуском

**Files:**
- Create: `src/main/settings-store.ts`
- Test: `src/main/settings-store.test.ts`

**Interfaces:**
- Consumes: `Settings`, `DEFAULT_SETTINGS` (`src/shared/settings.ts`, Task 1).
- Produces: `SettingsStore` class с методами `load(): Settings` и `save(settings: Settings): void`; конструктор `(settingsFilePath: string, setAutostart?: (enabled: boolean) => void)`. План Electron-обвязки передаёт `setAutostart = (enabled) => app.setLoginItemSettings({ openAtLogin: enabled })`.

- [ ] **Step 1: Написать падающие тесты**

```ts
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { SettingsStore } from './settings-store';
import { DEFAULT_SETTINGS } from '../shared/settings';

describe('SettingsStore', () => {
  let dir: string;
  let settingsFilePath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'phonebook-settings-'));
    settingsFilePath = join(dir, 'settings.json');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('returns defaults when no settings file exists', () => {
    const store = new SettingsStore(settingsFilePath);
    expect(store.load()).toEqual(DEFAULT_SETTINGS);
  });

  it('round-trips settings through save and load', () => {
    const store = new SettingsStore(settingsFilePath);
    const settings = { hotkey: 'Ctrl+Alt+P', autostart: false, sourcePath: 'C:\\a.xlsx' };
    store.save(settings);
    expect(store.load()).toEqual(settings);
  });

  it('falls back to defaults for a corrupt settings file', () => {
    writeFileSync(settingsFilePath, '{not json', 'utf-8');
    const store = new SettingsStore(settingsFilePath);
    expect(store.load()).toEqual(DEFAULT_SETTINGS);
  });

  it('falls back to per-field defaults when a field has the wrong type', () => {
    writeFileSync(settingsFilePath, JSON.stringify({ hotkey: 42, autostart: 'yes' }), 'utf-8');
    const store = new SettingsStore(settingsFilePath);
    expect(store.load()).toEqual(DEFAULT_SETTINGS);
  });

  it('calls the injected setAutostart callback on save with the new value', () => {
    const setAutostart = vi.fn();
    const store = new SettingsStore(settingsFilePath, setAutostart);
    store.save({ hotkey: 'Ctrl+Alt+P', autostart: false, sourcePath: '' });
    expect(setAutostart).toHaveBeenCalledWith(false);
  });

  it('does not throw when no setAutostart callback is provided', () => {
    const store = new SettingsStore(settingsFilePath);
    expect(() =>
      store.save({ hotkey: 'Ctrl+Alt+P', autostart: true, sourcePath: '' })
    ).not.toThrow();
  });

  it('creates the parent directory on save if missing', () => {
    const nestedPath = join(dir, 'nested', 'settings.json');
    const store = new SettingsStore(nestedPath);
    store.save({ hotkey: 'Ctrl+Alt+P', autostart: true, sourcePath: '' });
    expect(new SettingsStore(nestedPath).load()).toEqual({
      hotkey: 'Ctrl+Alt+P',
      autostart: true,
      sourcePath: '',
    });
  });
});
```

- [ ] **Step 2: Запустить тесты — убедиться, что падают**

Run: `pnpm test -- settings-store.test`
Expected: FAIL — `settings-store.ts` не существует.

- [ ] **Step 3: Реализовать `SettingsStore`**

```ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import { DEFAULT_SETTINGS, type Settings } from '../shared/settings';

export type AutostartSetter = (enabled: boolean) => void;

export class SettingsStore {
  constructor(
    private readonly settingsFilePath: string,
    private readonly setAutostart: AutostartSetter = () => {}
  ) {}

  load(): Settings {
    if (!existsSync(this.settingsFilePath)) {
      return { ...DEFAULT_SETTINGS };
    }
    try {
      const parsed = JSON.parse(readFileSync(this.settingsFilePath, 'utf-8'));
      return {
        hotkey: typeof parsed.hotkey === 'string' ? parsed.hotkey : DEFAULT_SETTINGS.hotkey,
        autostart:
          typeof parsed.autostart === 'boolean' ? parsed.autostart : DEFAULT_SETTINGS.autostart,
        sourcePath:
          typeof parsed.sourcePath === 'string' ? parsed.sourcePath : DEFAULT_SETTINGS.sourcePath,
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  save(settings: Settings): void {
    mkdirSync(dirname(this.settingsFilePath), { recursive: true });
    writeFileSync(this.settingsFilePath, JSON.stringify(settings, null, 2), 'utf-8');
    this.setAutostart(settings.autostart);
  }
}
```

- [ ] **Step 4: Запустить тесты — убедиться, что проходят**

Run: `pnpm test -- settings-store.test`
Expected: PASS, все тесты `SettingsStore` зелёные.

- [ ] **Step 5: Commit**

```bash
git add src/main/settings-store.ts src/main/settings-store.test.ts
git commit -m "feat: add SettingsStore with injectable autostart callback"
```

---

### Task 7: ExcelImporter — заглушка с фикстурой демо-контактов

**Files:**
- Create: `src/main/excel-importer.ts`
- Test: `src/main/excel-importer.test.ts`

**Interfaces:**
- Consumes: `Contact` (`src/shared/contact.ts`, Task 1).
- Produces: `importContacts(path: string): Promise<Contact[]>`, `ImportError` class — план Electron-обвязки вызывает `importContacts` из main-процесса и передаёт результат в `ContactRepository.save`. Контракт останется неизменным, когда заглушка будет заменена настоящим парсером.

- [ ] **Step 1: Написать падающие тесты**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { importContacts, ImportError } from './excel-importer';

describe('importContacts (stub)', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'phonebook-import-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('rejects with ImportError when the file does not exist', async () => {
    await expect(importContacts(join(dir, 'missing.xlsx'))).rejects.toBeInstanceOf(ImportError);
  });

  it('rejects with ImportError when the extension is not .xlsx', async () => {
    const csvPath = join(dir, 'contacts.csv');
    writeFileSync(csvPath, '', 'utf-8');
    await expect(importContacts(csvPath)).rejects.toBeInstanceOf(ImportError);
  });

  it('resolves with several dozen fixture contacts for a valid .xlsx path', async () => {
    const xlsxPath = join(dir, 'contacts.xlsx');
    writeFileSync(xlsxPath, '', 'utf-8');
    const contacts = await importContacts(xlsxPath);
    expect(contacts.length).toBeGreaterThanOrEqual(20);
    expect(contacts.every((c) => c.fullName.length > 0)).toBe(true);
  });

  it('produces contacts with varied division, department, and phone counts', async () => {
    const xlsxPath = join(dir, 'contacts.xlsx');
    writeFileSync(xlsxPath, '', 'utf-8');
    const contacts = await importContacts(xlsxPath);
    const divisions = new Set(contacts.map((c) => c.division));
    const phoneCounts = new Set(contacts.map((c) => c.phones.length));
    expect(divisions.size).toBeGreaterThan(1);
    expect(phoneCounts.has(0)).toBe(true);
    expect(phoneCounts.has(2)).toBe(true);
  });

  it('includes a contact with empty optional fields', async () => {
    const xlsxPath = join(dir, 'contacts.xlsx');
    writeFileSync(xlsxPath, '', 'utf-8');
    const contacts = await importContacts(xlsxPath);
    expect(contacts.some((c) => c.position === '' && c.division === '')).toBe(true);
  });

  it('produces stable ids across repeated imports of the same fixture', async () => {
    const xlsxPath = join(dir, 'contacts.xlsx');
    writeFileSync(xlsxPath, '', 'utf-8');
    const first = await importContacts(xlsxPath);
    const second = await importContacts(xlsxPath);
    expect(first.map((c) => c.id)).toEqual(second.map((c) => c.id));
  });
});
```

- [ ] **Step 2: Запустить тесты — убедиться, что падают**

Run: `pnpm test -- excel-importer.test`
Expected: FAIL — `excel-importer.ts` не существует.

- [ ] **Step 3: Реализовать заглушку и фикстуру**

```ts
import { existsSync } from 'fs';
import { extname } from 'path';
import type { Contact, Phone } from '../shared/contact';

export class ImportError extends Error {}

const DIVISIONS: { name: string; departments: string[] }[] = [
  { name: 'Административная дирекция', departments: ['Бухгалтерия', 'Кадры'] },
  {
    name: 'Дирекция по разработке',
    departments: ['Отдел бэкенда', 'Отдел фронтенда', 'QA'],
  },
  { name: 'Дирекция по продажам', departments: ['Отдел продаж', 'Отдел работы с клиентами'] },
];

const FIRST_NAMES = [
  'Иван', 'Пётр', 'Сергей', 'Анна', 'Мария', 'Ольга', 'Дмитрий', 'Елена', 'Николай', 'Татьяна',
];
const LAST_NAMES = [
  'Иванов', 'Петров', 'Сидоров', 'Кузнецова', 'Смирнова', 'Королёв', 'Фёдоров', 'Соколова', 'Волков', 'Морозова',
];
const POSITIONS = ['Менеджер', 'Руководитель отдела', 'Специалист', 'Инженер', 'Бухгалтер', 'Аналитик'];

function buildPhones(index: number): Phone[] {
  const phoneCount = index % 4;
  const phones: Phone[] = [];
  if (phoneCount >= 1) {
    phones.push({ label: 'Внутренний', number: `${10 + index}-${20 + index}` });
  }
  if (phoneCount >= 2) {
    phones.push({ label: 'Мобильный', number: `+7 900 ${100 + index}-${10 + index}-${20 + index}` });
  }
  if (phoneCount >= 3) {
    phones.push({ label: 'Факс', number: `+7 495 ${200 + index}-${30 + index}` });
  }
  return phones;
}

function buildFixtureContacts(): Contact[] {
  const contacts: Contact[] = [];
  let index = 0;
  for (const division of DIVISIONS) {
    for (const department of division.departments) {
      for (let i = 0; i < 5; i++) {
        index++;
        // Разные делители: одинаковый index % 10 у обоих массивов дал бы
        // всего 10 уникальных ФИО на 35 контактов, и поиск по имени возвращал
        // бы пачки полных тёзок вместо разброса.
        const lastName = LAST_NAMES[index % LAST_NAMES.length];
        const firstName =
          FIRST_NAMES[Math.floor(index / LAST_NAMES.length) % FIRST_NAMES.length];
        contacts.push({
          id: `demo-${index}`,
          fullName: `${lastName} ${firstName}`,
          position: POSITIONS[index % POSITIONS.length],
          division: division.name,
          department,
          phones: buildPhones(index),
        });
      }
    }
  }
  contacts.push({
    id: 'demo-edge-1',
    fullName: 'Безымянный Тестов',
    position: '',
    division: '',
    department: '',
    phones: [],
  });
  return contacts;
}

export async function importContacts(path: string): Promise<Contact[]> {
  if (!existsSync(path)) {
    throw new ImportError(`Файл не найден: ${path}`);
  }
  if (extname(path).toLowerCase() !== '.xlsx') {
    throw new ImportError(`Ожидается файл .xlsx: ${path}`);
  }
  return buildFixtureContacts();
}
```

- [ ] **Step 4: Запустить тесты — убедиться, что проходят**

Run: `pnpm test -- excel-importer.test`
Expected: PASS, все тесты `importContacts` зелёные.

- [ ] **Step 5: Прогнать весь набор тестов плана**

Run: `pnpm test`
Expected: все тесты (Task 1–7) зелёные.

Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add src/main/excel-importer.ts src/main/excel-importer.test.ts
git commit -m "feat: add ExcelImporter stub with deterministic fixture contacts"
```

---

## Self-Review Notes

- **Покрытие спеки:** типы данных (Task 1), нормализация/токенизация/скоринг/веса/AND/пустой запрос/подсветка (Task 2–4, все пункты раздела «Тестирование → SearchService» спеки), ContactRepository с битым кэшем и чужой `schemaVersion` (Task 5, раздел «Тестирование → ContactRepository» и «Краевые случаи → Кэша нет / не разбирается»), SettingsStore с автозапуском (Task 6, раздел «Тестирование → SettingsStore»), ExcelImporter-заглушка с фикстурой (Task 7, раздел «Main process → ExcelImporter»). Всё, что относится к Excel-парсеру, окнам, трею, хоткею, IPC и e2e, сознательно вынесено в план `2026-08-04-phonebook-electron-shell.md`.
- **Плейсхолдеры:** отсутствуют — каждый шаг содержит рабочий код.
- **Согласованность типов:** `Contact`/`Phone` (Task 1) используются без изменений в Task 2–7; `Settings`/`DEFAULT_SETTINGS` (Task 1) — без изменений в Task 6; сигнатура `search(contacts, query): RankedContact[]` из Task 4 — то, что план Electron-обвязки обязан импортировать как есть.

---

## Что изменилось при выполнении

План правился по ходу работы: каждое ревью находило дефекты в самом плане, а не
только в реализации. Текст выше уже исправлен, здесь — список правок, чтобы
следующий читатель не принял расхождение с git-историей за самодеятельность
исполнителей.

**До первой задачи (pre-flight):**

- Задачи 1 и 2 слиты: тест на форму типов проверял только литералы, которые сам
  же и создавал. У `contact.ts` нет исполняемого кода — его покрывает `typecheck`.
- Ассерция про хоткей по умолчанию ничего не проверяла на macOS — сделана
  безусловной.
- Ожидаемое значение в тесте `matchTier` («предпочитает начало слова»)
  противоречило реализации из этого же плана.

**По ходу выполнения:**

- `moduleResolution: "Node"` снят в TypeScript 7 → `nodenext`; конфиг Vitest
  переименован в `.mts`, иначе загрузчик Vite ругается на ESM в CommonJS.
- Нечёткий уровень удалял букву из запроса, а не из слова контакта, поэтому
  ловил пропуск только в хвосте слова. Решение пользователя: починить алгоритм.
- Совпадения разных токенов могли перекрыться в одном поле. Решение
  пользователя: склеивать диапазоны, второе вхождение не подсвечивать.
- `ContactRepository.save` писал поверх файла: обрыв записи уничтожал последний
  хороший кэш. Теперь временный файл + `renameSync`. `quarantine` мог бросить
  исключение из `load`, который обязан вернуть статус.
- Фикстура импортёра индексировала оба массива имён одним `index % 10` и давала
  10 уникальных ФИО на 35 контактов.

**По финальному ревью всей ветки:**

- `isValidCache` проверял только верхний уровень: кэш с обрезанными записями
  проходил как `ok` и ронял `search()` на `TypeError`. Теперь проверяется каждая
  запись, и кэш с любой битой записью считается непригодным целиком.
- Ошибка чтения и ошибка разбора были в одном `try`: временная блокировка файла
  на Windows отправляла здоровый кэш в `.bak`. Теперь карантин только для
  прочитанных, но негодных байт.
- Закрыты пробелы в тестах: перезапись существующего кэша, выживание битого
  файла при неудачном карантине, отсутствие вызова автозапуска в
  `SettingsStore.load()`.
- `SEARCHABLE_FIELDS` выводится из `FIELD_WEIGHTS`, чтобы списки не разъезжались.

Итог: 59 тестов, `pnpm typecheck` чист. Тестов в коде больше, чем в блоках выше:
блоки задач показывают минимум, с которого начинали, а не финальный набор.

## Правки после старта плана Electron-обвязки

- **`typescript` прижат к `~6.0.3`.** Angular объявляет peer-зависимость
  `typescript >=6.0 <6.1`, а Task 1 ставил его без версии и получал 7.x —
  `@angular/compiler-cli` на нём падает ещё до чтения исходников.
- **`src/shared/settings.ts` больше не читает `process.platform`.** Модуль
  импортирует и renderer, где `process` не существует: `contextIsolation`
  включён, `nodeIntegration` выключен. Обращение на верхнем уровне уронило бы
  экран первого запуска на `ReferenceError` — ошибка типов из `tsconfig.app.json`
  была лишь вестником. Вместо константы `DEFAULT_SETTINGS` модуль отдаёт
  `defaultSettings(platform: string)`; платформу подставляет `SettingsStore`,
  который живёт в main. Побочная польза: тест теперь проверяет обе ветки
  напрямую, а не повторяет производственное выражение.

## Передаётся следующему этапу

- **Отбрасывание контактов без `fullName` при импорте** (Global Constraints)
  реализует настоящий парсер: заглушка таких контактов не производит, и фильтр
  сейчас был бы мёртвым кодом. Место для него — граница `importContacts`.
- **`RankedContact.matches`** протестирован, но потребителя у него пока нет. План
  Electron-обвязки обязан подсветить эти диапазоны в панели поиска — иначе
  ветка отдаёт возможность, которой продукт не пользуется.

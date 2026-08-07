import type { InitState } from './app-context';
import type { SetupMode } from '../shared/ipc';

/**
 * Входные данные, от которых зависит решение о том, что показать пользователю
 * на старте. Чистая функция ниже не совершает никаких эффектов сама — она
 * только решает, что нужно сделать; выполняет это уже main.ts.
 */
export interface StartupPolicyInput {
  initState: InitState;
  // Имеет значение только когда initState === 'ready': до этой точки хоткей
  // ещё не из чего применять.
  hotkeyRegistered: boolean;
  // Текущая настроенная комбинация — нужна только для текста уведомления
  // о занятом хоткее.
  hotkey: string;
  // null, если значок в трее создался успешно; иначе — текст причины сбоя.
  trayError: string | null;
}

export type StartupAction =
  | { kind: 'notify'; title: string; body: string }
  | { kind: 'dialog'; message: string; detail: string }
  | { kind: 'openSetup'; mode: SetupMode };

/**
 * Решает всю стартовую политику одним местом: повреждённый кэш → уведомление
 * + экран первого запуска; занятый хоткей → уведомление + настройки; сбой
 * создания значка в трее → диалог + запасной экран. main.ts лишь исполняет
 * возвращённый список действий по порядку — сам он ничего не решает.
 *
 * Действия из разных причин не исключают друг друга и могут сработать оба
 * сразу (например: трей не создался, а кэш ещё и повреждён) — ровно так же,
 * как было устроено до выделения этой функции.
 */
export function planStartup(input: StartupPolicyInput): StartupAction[] {
  const actions: StartupAction[] = [];

  // Окно настроек открывается не больше одного раза, даже когда причин
  // несколько: до выделения этой функции повторный вызов был безвреден только
  // потому, что SetupWindow.open на уже открытом окне ничего не делает. Здесь
  // это выражено явно, иначе список действий содержал бы дубликаты.
  let openSetup: SetupMode | null = null;

  if (input.trayError !== null) {
    actions.push({
      kind: 'dialog',
      message: 'Не удалось создать значок в системном трее',
      detail: `${input.trayError}\nПриложение продолжит работу через окно настроек.`,
    });
    openSetup = input.initState === 'ready' ? 'settings' : 'first-run';
  }

  if (input.initState === 'ready') {
    if (!input.hotkeyRegistered) {
      actions.push({
        kind: 'notify',
        title: 'Адресная книга',
        body: `Комбинация ${input.hotkey} занята. Назначьте другую в настройках.`,
      });
      openSetup = 'settings';
    }
  } else {
    if (input.initState === 'corrupt-cache') {
      actions.push({
        kind: 'notify',
        title: 'Адресная книга',
        body: 'Кэш контактов повреждён и сохранён рядом как .bak. Выберите файл заново.',
      });
    }
    openSetup = 'first-run';
  }

  if (openSetup !== null) {
    actions.push({ kind: 'openSetup', mode: openSetup });
  }

  return actions;
}

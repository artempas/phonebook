import { describe, it, expect } from 'vitest';
import { planStartup } from './startup-policy';

const HOTKEY = 'Ctrl+Shift+Space';

describe('planStartup', () => {
  it('does nothing when the cache is ready, the hotkey registered, and the tray came up', () => {
    expect(
      planStartup({ initState: 'ready', hotkeyRegistered: true, hotkey: HOTKEY, trayError: null })
    ).toEqual([]);
  });

  it('notifies and opens settings when the cache is ready but the hotkey is busy', () => {
    expect(
      planStartup({ initState: 'ready', hotkeyRegistered: false, hotkey: HOTKEY, trayError: null })
    ).toEqual([
      {
        kind: 'notify',
        title: 'Адресная книга',
        body: `Комбинация ${HOTKEY} занята. Назначьте другую в настройках.`,
      },
      { kind: 'openSetup', mode: 'settings' },
    ]);
  });

  it('notifies and opens first-run when the cache is corrupt', () => {
    expect(
      planStartup({
        initState: 'corrupt-cache',
        hotkeyRegistered: false,
        hotkey: HOTKEY,
        trayError: null,
      })
    ).toEqual([
      {
        kind: 'notify',
        title: 'Адресная книга',
        body: 'Кэш контактов повреждён и сохранён рядом как .bak. Выберите файл заново.',
      },
      { kind: 'openSetup', mode: 'first-run' },
    ]);
  });

  it('opens first-run without a notification on a clean profile with no cache', () => {
    expect(
      planStartup({ initState: 'no-cache', hotkeyRegistered: false, hotkey: HOTKEY, trayError: null })
    ).toEqual([{ kind: 'openSetup', mode: 'first-run' }]);
  });

  it('shows a dialog and opens the settings-mode fallback when the tray fails on a ready profile', () => {
    expect(
      planStartup({ initState: 'ready', hotkeyRegistered: true, hotkey: HOTKEY, trayError: 'boom' })
    ).toEqual([
      {
        kind: 'dialog',
        message: 'Не удалось создать значок в системном трее',
        detail: 'boom\nПриложение продолжит работу через окно настроек.',
      },
      { kind: 'openSetup', mode: 'settings' },
    ]);
  });

  it('shows a dialog and opens the first-run fallback when the tray fails with no cache', () => {
    expect(
      planStartup({ initState: 'no-cache', hotkeyRegistered: false, hotkey: HOTKEY, trayError: 'boom' })
    ).toEqual([
      {
        kind: 'dialog',
        message: 'Не удалось создать значок в системном трее',
        detail: 'boom\nПриложение продолжит работу через окно настроек.',
      },
      { kind: 'openSetup', mode: 'first-run' },
    ]);
  });

  it('combines the tray-failure and hotkey-busy actions when both happen together', () => {
    expect(
      planStartup({ initState: 'ready', hotkeyRegistered: false, hotkey: HOTKEY, trayError: 'boom' })
    ).toEqual([
      {
        kind: 'dialog',
        message: 'Не удалось создать значок в системном трее',
        detail: 'boom\nПриложение продолжит работу через окно настроек.',
      },
      {
        kind: 'notify',
        title: 'Адресная книга',
        body: `Комбинация ${HOTKEY} занята. Назначьте другую в настройках.`,
      },
      // Обе причины требуют открыть настройки, но действие одно: дубликат был
      // бы безвреден при исполнении и всё равно вводил бы в заблуждение.
      { kind: 'openSetup', mode: 'settings' },
    ]);
  });

  it('combines the tray-failure and corrupt-cache actions when both happen together', () => {
    expect(
      planStartup({
        initState: 'corrupt-cache',
        hotkeyRegistered: false,
        hotkey: HOTKEY,
        trayError: 'boom',
      })
    ).toEqual([
      {
        kind: 'dialog',
        message: 'Не удалось создать значок в системном трее',
        detail: 'boom\nПриложение продолжит работу через окно настроек.',
      },
      {
        kind: 'notify',
        title: 'Адресная книга',
        body: 'Кэш контактов повреждён и сохранён рядом как .bak. Выберите файл заново.',
      },
      { kind: 'openSetup', mode: 'first-run' },
    ]);
  });
});

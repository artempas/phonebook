import { describe, it, expect, vi } from 'vitest';
import {
  applySettings,
  handleHide,
  importWithLocalChangesChoice,
  localChangesChoiceFromResponse,
  showImportDuplicates,
} from './ipc-handlers';
import type { Settings } from '../shared/settings';
import type { ImportResult } from '../shared/ipc';
import type { HotkeyService } from './hotkey-service';
import type { SettingsStore } from './settings-store';
import type { PopupWindow } from './popup-window';
import type { SetupWindow } from './setup-window';
import type { DuplicatesWindow } from './duplicates-window';
import type { BrowserWindow } from 'electron';
import type { Contact } from '../shared/contact';

type FakeHotkeys = Pick<HotkeyService, 'apply' | 'release' | 'current'> & {
  current: string | null;
  applyLog: string[];
  released: boolean;
};

function fakeHotkeys(options: { current?: string | null; rejects?: string[] } = {}): FakeHotkeys {
  const rejects = new Set(options.rejects ?? []);
  const fake: FakeHotkeys = {
    current: options.current ?? null,
    applyLog: [],
    released: false,
    apply(accelerator: string): boolean {
      fake.applyLog.push(accelerator);
      if (rejects.has(accelerator)) {
        return false;
      }
      fake.current = accelerator;
      return true;
    },
    release(): void {
      fake.released = true;
      fake.current = null;
    },
  };
  return fake;
}

function fakeStore(save: (settings: Settings) => void): Pick<SettingsStore, 'save'> {
  return { save };
}

const SETTINGS: Settings = { hotkey: 'Ctrl+Alt+P', autostart: true, sourcePath: '' };

describe('applySettings', () => {
  it('rejects and never writes to disk when the OS refuses the new hotkey', () => {
    const hotkeys = fakeHotkeys({ current: 'Ctrl+Shift+Space', rejects: [SETTINGS.hotkey] });
    const save = vi.fn();
    const result = applySettings(hotkeys, fakeStore(save), SETTINGS, () => {});

    expect(result).toEqual({
      ok: false,
      error: `Не удалось назначить комбинацию ${SETTINGS.hotkey}`,
    });
    expect(save).not.toHaveBeenCalled();
    expect(hotkeys.current).toBe('Ctrl+Shift+Space');
  });

  it('applies the hotkey and writes the settings on the happy path', () => {
    const hotkeys = fakeHotkeys({ current: 'Ctrl+Shift+Space' });
    const save = vi.fn();
    const result = applySettings(hotkeys, fakeStore(save), SETTINGS, () => {});

    expect(result).toEqual({ ok: true });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(SETTINGS);
    expect(hotkeys.current).toBe(SETTINGS.hotkey);
  });

  it('restores the previous accelerator when the disk write fails and one existed', () => {
    const hotkeys = fakeHotkeys({ current: 'Ctrl+Shift+Space' });
    const save = vi.fn(() => {
      throw new Error('EACCES: permission denied');
    });
    const result = applySettings(hotkeys, fakeStore(save), SETTINGS, () => {});

    expect(result).toEqual({ ok: false, error: 'EACCES: permission denied' });
    // Живой хоткей обязан вернуться на прежний, а не остаться на новом,
    // который не лёг на диск.
    expect(hotkeys.current).toBe('Ctrl+Shift+Space');
    expect(hotkeys.applyLog).toEqual([SETTINGS.hotkey, 'Ctrl+Shift+Space']);
    expect(hotkeys.released).toBe(false);
  });

  it('releases the hotkey when the disk write fails and there was no previous accelerator', () => {
    const hotkeys = fakeHotkeys({ current: null });
    const save = vi.fn(() => {
      throw new Error('disk full');
    });
    const result = applySettings(hotkeys, fakeStore(save), SETTINGS, () => {});

    expect(result).toEqual({ ok: false, error: 'disk full' });
    expect(hotkeys.released).toBe(true);
    expect(hotkeys.current).toBeNull();
  });
});

describe('showImportDuplicates', () => {
  function contact(id: string): Contact {
    return { id, fullName: id, position: '', division: '', department: '', phones: [] };
  }

  function fakeDuplicatesWindow(): {
    duplicates: Pick<DuplicatesWindow, 'open'>;
    open: ReturnType<typeof vi.fn>;
  } {
    const open = vi.fn();
    return { duplicates: { open }, open };
  }

  it('opens the duplicates window when the import found any', () => {
    const { duplicates, open } = fakeDuplicatesWindow();
    const pair = { imported: contact('i'), manual: contact('m') };
    const result: ImportResult = {
      ok: true,
      fileName: 'book.xlsx',
      sourcePath: 'C:\\book.xlsx',
      contactCount: 1,
      duplicates: [pair],
    };
    showImportDuplicates(result, duplicates);
    expect(open).toHaveBeenCalledWith([pair]);
  });

  it('does nothing when the import found no duplicates', () => {
    const { duplicates, open } = fakeDuplicatesWindow();
    const result: ImportResult = {
      ok: true,
      fileName: 'book.xlsx',
      sourcePath: 'C:\\book.xlsx',
      contactCount: 1,
      duplicates: [],
    };
    showImportDuplicates(result, duplicates);
    expect(open).not.toHaveBeenCalled();
  });

  it('does nothing when the import failed', () => {
    const { duplicates, open } = fakeDuplicatesWindow();
    showImportDuplicates({ ok: false, error: 'nope' }, duplicates);
    expect(open).not.toHaveBeenCalled();
  });
});

describe('localChangesChoiceFromResponse', () => {
  it('maps the first button to keeping the changes', () => {
    expect(localChangesChoiceFromResponse(0)).toBe('keep');
  });

  it('maps the second button to resetting the changes', () => {
    expect(localChangesChoiceFromResponse(1)).toBe('reset');
  });

  it('treats closing the dialog or the third button as a cancellation', () => {
    expect(localChangesChoiceFromResponse(2)).toBe('cancel');
    expect(localChangesChoiceFromResponse(-1)).toBe('cancel');
  });
});

describe('importWithLocalChangesChoice', () => {
  it('imports without asking when there are no local changes', async () => {
    const runImport = vi.fn(async () => ({
      ok: true as const,
      fileName: 'book.xlsx',
      sourcePath: 'book.xlsx',
      contactCount: 1,
      duplicates: [],
    }));
    const context = { hasLocalChanges: false, localChangesCount: 0, runImport };

    await importWithLocalChangesChoice(context, 'book.xlsx', null);

    expect(runImport).toHaveBeenCalledWith('book.xlsx', { keepLocalChanges: true });
  });
});

describe('handleHide', () => {
  const popupBrowserWindow = { name: 'popup' } as unknown as BrowserWindow;
  const setupBrowserWindow = { name: 'setup' } as unknown as BrowserWindow;
  const contactBrowserWindow = { name: 'contact' } as unknown as BrowserWindow;
  const strangerWindow = { name: 'stranger' } as unknown as BrowserWindow;

  function fakePopup(): { popup: Pick<PopupWindow, 'browserWindow' | 'hide'>; hide: ReturnType<typeof vi.fn> } {
    const hide = vi.fn();
    const popup: Pick<PopupWindow, 'browserWindow' | 'hide'> = { browserWindow: popupBrowserWindow, hide };
    return { popup, hide };
  }

  function fakeClosable(browserWindow: BrowserWindow | null): {
    window: Pick<SetupWindow, 'browserWindow' | 'close'>;
    close: ReturnType<typeof vi.fn>;
  } {
    const close = vi.fn();
    return { window: { browserWindow, close }, close };
  }

  it('hides the popup when the sender is the popup window', () => {
    const { popup, hide } = fakePopup();
    const { window: setup, close } = fakeClosable(setupBrowserWindow);
    handleHide(popupBrowserWindow, popup, [setup]);
    expect(hide).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
  });

  it('closes the setup window when the sender is the setup window', () => {
    const { popup, hide } = fakePopup();
    const { window: setup, close } = fakeClosable(setupBrowserWindow);
    handleHide(setupBrowserWindow, popup, [setup]);
    expect(close).toHaveBeenCalledTimes(1);
    expect(hide).not.toHaveBeenCalled();
  });

  it('closes only the window that sent hide, out of several open ones', () => {
    const { popup, hide } = fakePopup();
    const setup = fakeClosable(setupBrowserWindow);
    const contact = fakeClosable(contactBrowserWindow);
    handleHide(contactBrowserWindow, popup, [setup.window, contact.window]);
    expect(contact.close).toHaveBeenCalledTimes(1);
    expect(setup.close).not.toHaveBeenCalled();
    expect(hide).not.toHaveBeenCalled();
  });

  it('ignores an unrecognised sender instead of defaulting to closing settings', () => {
    const { popup, hide } = fakePopup();
    const { window: setup, close } = fakeClosable(setupBrowserWindow);
    handleHide(strangerWindow, popup, [setup]);
    expect(hide).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it('ignores a null sender (BrowserWindow.fromWebContents on an already-destroyed webContents)', () => {
    // This is exactly the setup-window double-close scenario (Minor G): main
    // already closed the setup window on a successful save, and a stray hide()
    // from that same now-destroyed renderer must not fall through to closing
    // whichever window happens to be the current settings owner.
    const { popup, hide } = fakePopup();
    const { window: setup, close } = fakeClosable(setupBrowserWindow);
    handleHide(null, popup, [setup]);
    expect(hide).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it('ignores a null sender even when a closable window is itself closed (browserWindow === null)', () => {
    // Оба сравниваемых значения здесь null, и наивное сравнение совпало бы:
    // hide() от уже уничтоженного рендерера закрыл бы «закрытое» окно, а на
    // деле — то, что окажется следующим в списке.
    const { popup, hide } = fakePopup();
    const closed = fakeClosable(null);
    const contact = fakeClosable(contactBrowserWindow);
    handleHide(null, popup, [closed.window, contact.window]);
    expect(closed.close).not.toHaveBeenCalled();
    expect(contact.close).not.toHaveBeenCalled();
    expect(hide).not.toHaveBeenCalled();
  });
});

import { describe, it, expect, vi } from 'vitest';
import { applySettings } from './ipc-handlers';
import type { Settings } from '../shared/settings';
import type { HotkeyService } from './hotkey-service';
import type { SettingsStore } from './settings-store';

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

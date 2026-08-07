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

function throwingShortcuts(throwOn: string): ShortcutApi {
  return {
    register(accelerator: string): boolean {
      if (accelerator === throwOn) {
        throw new Error(`Accelerator "${accelerator}" is not a valid accelerator.`);
      }
      return true;
    },
    unregister(): void {},
    isRegistered(): boolean {
      return false;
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

  it('returns false instead of throwing when register() throws on an unparseable accelerator', () => {
    const service = new HotkeyService(throwingShortcuts('Meta'));
    expect(() => service.test('Meta')).not.toThrow();
    expect(service.test('Meta')).toBe(false);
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

  it('returns false instead of throwing when register() throws and there was no previous accelerator', () => {
    const service = new HotkeyService(throwingShortcuts('Meta'));
    expect(() => service.apply('Meta', () => {})).not.toThrow();
    expect(service.apply('Meta', () => {})).toBe(false);
    expect(service.current).toBeNull();
  });

  it('restores the previous accelerator when register() throws on the new one', () => {
    const shortcuts = throwingShortcuts('Meta');
    const service = new HotkeyService(shortcuts);
    expect(service.apply('Ctrl+Shift+Space', () => {})).toBe(true);
    expect(() => service.apply('Meta', () => {})).not.toThrow();
    expect(service.apply('Meta', () => {})).toBe(false);
    expect(service.current).toBe('Ctrl+Shift+Space');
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

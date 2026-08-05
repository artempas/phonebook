import { describe, it, expect } from 'vitest';
import { defaultSettings } from './settings';

describe('defaultSettings', () => {
  it('defaults autostart to true', () => {
    expect(defaultSettings('win32').autostart).toBe(true);
  });

  it('defaults sourcePath to an empty string', () => {
    expect(defaultSettings('win32').sourcePath).toBe('');
  });

  it('uses the Cmd accelerator on darwin', () => {
    expect(defaultSettings('darwin').hotkey).toBe('Cmd+Shift+Space');
  });

  it('uses the Ctrl accelerator on win32', () => {
    expect(defaultSettings('win32').hotkey).toBe('Ctrl+Shift+Space');
  });

  it('uses the Ctrl accelerator on linux', () => {
    expect(defaultSettings('linux').hotkey).toBe('Ctrl+Shift+Space');
  });
});

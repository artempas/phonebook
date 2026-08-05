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

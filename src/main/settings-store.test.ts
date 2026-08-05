import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { SettingsStore } from './settings-store';
import { defaultSettings } from '../shared/settings';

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
    expect(store.load()).toEqual(defaultSettings(process.platform));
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
    expect(store.load()).toEqual(defaultSettings(process.platform));
  });

  it('falls back to per-field defaults when a field has the wrong type', () => {
    writeFileSync(settingsFilePath, JSON.stringify({ hotkey: 42, autostart: 'yes' }), 'utf-8');
    const store = new SettingsStore(settingsFilePath);
    expect(store.load()).toEqual(defaultSettings(process.platform));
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

  it('does not invoke the setAutostart callback on load', () => {
    const store = new SettingsStore(settingsFilePath);
    store.save({ hotkey: 'Ctrl+Alt+P', autostart: true, sourcePath: 'C:\\a.xlsx' });

    const spy = vi.fn();
    new SettingsStore(settingsFilePath, spy).load();
    expect(spy).not.toHaveBeenCalled();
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

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, readFileSync } from 'fs';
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

  it('falls back to defaults and quarantines an unparseable settings file to .bak', () => {
    writeFileSync(settingsFilePath, '{not json', 'utf-8');
    const store = new SettingsStore(settingsFilePath);
    expect(store.load()).toEqual(defaultSettings(process.platform));
    // Повреждённый файл откладывается, а не пропадает: без этого следующий
    // save() молча перезаписал бы прежний хоткей и автозапуск дефолтами.
    expect(existsSync(`${settingsFilePath}.bak`)).toBe(true);
    expect(readFileSync(`${settingsFilePath}.bak`, 'utf-8')).toBe('{not json');
    expect(existsSync(settingsFilePath)).toBe(false);
  });

  it('falls back to per-field defaults when a field has the wrong type, without quarantining', () => {
    writeFileSync(settingsFilePath, JSON.stringify({ hotkey: 42, autostart: 'yes' }), 'utf-8');
    const store = new SettingsStore(settingsFilePath);
    expect(store.load()).toEqual(defaultSettings(process.platform));
    // Файл распарсился — это не повреждение, просто неожиданная форма
    // данных, и терять его в .bak не за что.
    expect(existsSync(`${settingsFilePath}.bak`)).toBe(false);
    expect(existsSync(settingsFilePath)).toBe(true);
  });

  it('falls back to defaults without throwing when a parsed settings file is not an object', () => {
    writeFileSync(settingsFilePath, '42', 'utf-8');
    const store = new SettingsStore(settingsFilePath);
    expect(store.load()).toEqual(defaultSettings(process.platform));
    expect(existsSync(`${settingsFilePath}.bak`)).toBe(false);
  });

  it('does not throw when quarantining a corrupt settings file fails', () => {
    writeFileSync(settingsFilePath, '{not json', 'utf-8');
    // Занимаем путь .bak директорией, чтобы renameSync не мог его перезаписать.
    mkdirSync(`${settingsFilePath}.bak`);
    const store = new SettingsStore(settingsFilePath);
    expect(() => store.load()).not.toThrow();
    expect(store.load()).toEqual(defaultSettings(process.platform));
    // Не теряем и битый файл: сбой карантина оставляет его на месте, а не
    // стирает.
    expect(existsSync(settingsFilePath)).toBe(true);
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

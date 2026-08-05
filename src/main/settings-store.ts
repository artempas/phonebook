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

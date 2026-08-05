export interface Settings {
  hotkey: string;
  autostart: boolean;
  sourcePath: string;
}

export const DEFAULT_SETTINGS: Settings = {
  hotkey: process.platform === 'darwin' ? 'Cmd+Shift+Space' : 'Ctrl+Shift+Space',
  autostart: true,
  sourcePath: '',
};

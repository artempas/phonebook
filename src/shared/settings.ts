export interface Settings {
  hotkey: string;
  autostart: boolean;
  sourcePath: string;
}

export const DEFAULT_HOTKEY = 'Ctrl+Shift+Space';
export const DEFAULT_HOTKEY_MAC = 'Cmd+Shift+Space';

// Платформа приходит параметром, а не читается из process: этот модуль
// импортирует и renderer, где process не существует (contextIsolation
// включён, nodeIntegration выключен), и обращение к нему на верхнем уровне
// уронило бы экран первого запуска на ReferenceError.
export function defaultSettings(platform: string): Settings {
  return {
    hotkey: platform === 'darwin' ? DEFAULT_HOTKEY_MAC : DEFAULT_HOTKEY,
    autostart: true,
    sourcePath: '',
  };
}

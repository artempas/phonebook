export interface BackgroundOptions {
  backgroundMaterial?: 'acrylic';
  vibrancy?: 'under-window';
  backgroundColor?: string;
}

// Непрозрачный запасной вариант тёмный: панель чаще открывают поверх тёмного
// окружения, и тёмный фон на светлой системе заметен меньше, чем светлый на
// тёмной. На системах со стеклом цвет не виден вовсе.
const SOLID = '#1c1c1f';

const WINDOWS_11_BUILD = 22000;

export function backgroundOptions(platform: string, release: string): BackgroundOptions {
  if (platform === 'darwin') {
    return { vibrancy: 'under-window' };
  }

  if (platform === 'win32') {
    // os.release() на Windows выглядит как '10.0.22631'; Windows 11 — та же
    // мажорная версия, отличается только номером сборки.
    const build = Number(release.split('.')[2]);
    if (Number.isFinite(build) && build >= WINDOWS_11_BUILD) {
      return { backgroundMaterial: 'acrylic' };
    }
  }

  return { backgroundColor: SOLID };
}

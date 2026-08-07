export interface BackgroundOptions {
  backgroundMaterial?: 'acrylic';
  vibrancy?: 'under-window';
  backgroundColor?: string;
}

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

  return { };
}

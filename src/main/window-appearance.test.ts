import { describe, it, expect } from 'vitest';
import { backgroundOptions } from './window-appearance';

describe('backgroundOptions', () => {
  it('asks for acrylic on Windows 11', () => {
    expect(backgroundOptions('win32', '10.0.22631')).toEqual({ backgroundMaterial: 'acrylic' });
  });

  it('asks for vibrancy on macOS', () => {
    expect(backgroundOptions('darwin', '23.5.0')).toEqual({ vibrancy: 'under-window' });
  });

  // Окно панели создаётся с transparent: true, поэтому фон целиком рисует CSS.
  // Задавать backgroundColor здесь нельзя: он проступил бы за скруглёнными
  // углами панели вместо прозрачности.
  it('leaves the background to CSS on Windows 10', () => {
    expect(backgroundOptions('win32', '10.0.19045')).toEqual({});
  });

  it('leaves the background to CSS on Linux', () => {
    expect(backgroundOptions('linux', '6.8.0')).toEqual({});
  });

  it('leaves the background to CSS when the Windows release cannot be parsed', () => {
    expect(backgroundOptions('win32', 'unknown')).toEqual({});
  });
});

import { describe, it, expect } from 'vitest';
import { backgroundOptions } from './window-appearance';

describe('backgroundOptions', () => {
  it('asks for acrylic on Windows 11', () => {
    expect(backgroundOptions('win32', '10.0.22631')).toEqual({ backgroundMaterial: 'acrylic' });
  });

  it('falls back to a solid colour on Windows 10', () => {
    expect(backgroundOptions('win32', '10.0.19045')).toEqual({ backgroundColor: '#1c1c1f' });
  });

  it('asks for vibrancy on macOS', () => {
    expect(backgroundOptions('darwin', '23.5.0')).toEqual({ vibrancy: 'under-window' });
  });

  it('falls back to a solid colour on Linux', () => {
    expect(backgroundOptions('linux', '6.8.0')).toEqual({ backgroundColor: '#1c1c1f' });
  });

  it('falls back to a solid colour when the Windows release cannot be parsed', () => {
    expect(backgroundOptions('win32', 'unknown')).toEqual({ backgroundColor: '#1c1c1f' });
  });
});

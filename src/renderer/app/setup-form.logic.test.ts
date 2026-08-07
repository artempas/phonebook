import { describe, it, expect } from 'vitest';
import { canSubmitSetup } from './setup-form.logic';

describe('canSubmitSetup', () => {
  it('is false in first-run mode when a sourcePath is prefilled but not picked this session', () => {
    // Экран первого запуска после повреждённого кэша: settings.json ещё
    // хранит sourcePath от старой книги, но пользователь ничего не выбирал.
    expect(
      canSubmitSetup({
        mode: 'first-run',
        hotkey: 'Ctrl+Shift+Space',
        sourcePath: 'C:\\old.xlsx',
        sourcePickedThisSession: false,
      })
    ).toBe(false);
  });

  it('is true in first-run mode once the user picks a source in this session', () => {
    expect(
      canSubmitSetup({
        mode: 'first-run',
        hotkey: 'Ctrl+Shift+Space',
        sourcePath: 'C:\\new.xlsx',
        sourcePickedThisSession: true,
      })
    ).toBe(true);
  });

  it('is false in first-run mode when the hotkey is still empty, even after picking a source', () => {
    expect(
      canSubmitSetup({
        mode: 'first-run',
        hotkey: '',
        sourcePath: 'C:\\new.xlsx',
        sourcePickedThisSession: true,
      })
    ).toBe(false);
  });

  it('is true in settings mode with an existing sourcePath, without requiring a pick this session', () => {
    expect(
      canSubmitSetup({
        mode: 'settings',
        hotkey: 'Ctrl+Shift+Space',
        sourcePath: 'C:\\existing.xlsx',
        sourcePickedThisSession: false,
      })
    ).toBe(true);
  });

  it('is false in settings mode when sourcePath is empty', () => {
    expect(
      canSubmitSetup({
        mode: 'settings',
        hotkey: 'Ctrl+Shift+Space',
        sourcePath: '',
        sourcePickedThisSession: false,
      })
    ).toBe(false);
  });

  it('is false in settings mode when the hotkey is empty', () => {
    expect(
      canSubmitSetup({
        mode: 'settings',
        hotkey: '',
        sourcePath: 'C:\\existing.xlsx',
        sourcePickedThisSession: false,
      })
    ).toBe(false);
  });
});

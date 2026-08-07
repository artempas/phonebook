import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildAccelerator, HotkeyCaptureComponent } from './hotkey-capture.component';

interface KeyLike {
  key: string;
  code: string;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
}

const event = (init: KeyLike): KeyboardEvent =>
  ({
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ...init,
  }) as unknown as KeyboardEvent;

describe('buildAccelerator', () => {
  it('builds a letter combination with modifiers', () => {
    expect(buildAccelerator(event({ key: 'p', code: 'KeyP', ctrlKey: true, shiftKey: true }))).toBe(
      'Ctrl+Shift+P'
    );
  });

  it('builds a digit combination', () => {
    expect(buildAccelerator(event({ key: '5', code: 'Digit5' }))).toBe('5');
  });

  it('builds Space', () => {
    expect(buildAccelerator(event({ key: ' ', code: 'Space' }))).toBe('Space');
  });

  it('translates ArrowUp to Up, not Electron-unparseable ArrowUp', () => {
    expect(buildAccelerator(event({ key: 'ArrowUp', code: 'ArrowUp' }))).toBe('Up');
  });

  it('translates ArrowDown to Down', () => {
    expect(buildAccelerator(event({ key: 'ArrowDown', code: 'ArrowDown' }))).toBe('Down');
  });

  it('translates ArrowLeft to Left', () => {
    expect(buildAccelerator(event({ key: 'ArrowLeft', code: 'ArrowLeft' }))).toBe('Left');
  });

  it('translates ArrowRight to Right', () => {
    expect(buildAccelerator(event({ key: 'ArrowRight', code: 'ArrowRight' }))).toBe('Right');
  });

  it('translates Enter to Return', () => {
    expect(buildAccelerator(event({ key: 'Enter', code: 'Enter' }))).toBe('Return');
  });

  it('uses Meta rather than Cmd for the meta modifier', () => {
    expect(buildAccelerator(event({ key: 'p', code: 'KeyP', metaKey: true }))).toBe('Meta+P');
  });
});

function keydownEvent(init: KeyLike): KeyboardEvent {
  return {
    ...event(init),
    preventDefault: () => {},
    stopPropagation: () => {},
  } as unknown as KeyboardEvent;
}

describe('HotkeyCaptureComponent probeFailed', () => {
  beforeEach(() => {
    (globalThis as Record<string, unknown>).window = globalThis;
  });

  // Важно Task Important B: родитель узнаёт о провале пробы через отдельное
  // событие, а не заглядывая в приватный error() ребёнка — этот сигнал должен
  // пережить следующую запись, в отличие от error().
  it('emits probeFailed when the OS refuses the accelerator', async () => {
    (window as unknown as { phonebook: { tryHotkey: () => Promise<boolean> } }).phonebook = {
      tryHotkey: async () => false,
    };
    const component = new HotkeyCaptureComponent();
    const emitted = vi.fn();
    component.probeFailed.subscribe(emitted);
    component.startRecording();

    await component.onKeyDown(keydownEvent({ key: 'p', code: 'KeyP', ctrlKey: true }));

    expect(emitted).toHaveBeenCalledTimes(1);
    expect(component.error()).toContain('недоступна');
  });

  it('emits probeFailed when tryHotkey throws on an unparseable accelerator', async () => {
    (window as unknown as { phonebook: { tryHotkey: () => Promise<boolean> } }).phonebook = {
      tryHotkey: async () => {
        throw new Error('not a valid accelerator');
      },
    };
    const component = new HotkeyCaptureComponent();
    const emitted = vi.fn();
    component.probeFailed.subscribe(emitted);
    component.startRecording();

    await component.onKeyDown(keydownEvent({ key: 'p', code: 'KeyP', ctrlKey: true }));

    expect(emitted).toHaveBeenCalledTimes(1);
    expect(component.error()).toContain('не распознана');
  });

  it('does not emit probeFailed when the accelerator is accepted', async () => {
    (window as unknown as { phonebook: { tryHotkey: () => Promise<boolean> } }).phonebook = {
      tryHotkey: async () => true,
    };
    const component = new HotkeyCaptureComponent();
    const emitted = vi.fn();
    component.probeFailed.subscribe(emitted);
    component.startRecording();

    await component.onKeyDown(keydownEvent({ key: 'p', code: 'KeyP', ctrlKey: true }));

    expect(emitted).not.toHaveBeenCalled();
  });
});

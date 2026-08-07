import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PopupWindow } from './popup-window';

// vi.mock(...) below is hoisted above these imports/declarations by vitest —
// wrapping the fakes in vi.hoisted() keeps them defined before that hoisted
// call runs, instead of hitting a TDZ ReferenceError.
const { FakeBrowserWindow } = vi.hoisted(() => {
  class FakeWebContents {
    windowOpenHandler: (() => { action: string }) | null = null;
    willNavigateHandlers: Array<(event: { preventDefault: () => void }) => void> = [];
    loading = false;

    setWindowOpenHandler(handler: () => { action: string }): void {
      this.windowOpenHandler = handler;
    }

    on(event: string, cb: (event: { preventDefault: () => void }) => void): void {
      if (event === 'will-navigate') {
        this.willNavigateHandlers.push(cb);
      }
    }

    once(): void {}
    send(): void {}
    isLoading(): boolean {
      return this.loading;
    }
  }

  class FakeBrowserWindow {
    static instances: FakeBrowserWindow[] = [];

    readonly webContents = new FakeWebContents();
    private visible = false;

    constructor(public readonly opts: unknown) {
      FakeBrowserWindow.instances.push(this);
    }

    loadFile(): void {}
    show(): void {
      this.visible = true;
    }
    hide(): void {
      this.visible = false;
    }
    focus(): void {}
    isVisible(): boolean {
      return this.visible;
    }
    setBounds(): void {}
    on(): void {}
  }

  return { FakeBrowserWindow };
});

vi.mock('electron', () => ({
  BrowserWindow: FakeBrowserWindow,
  screen: {
    getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1000, height: 800 } }),
  },
}));

describe('PopupWindow navigation lockdown', () => {
  beforeEach(() => {
    FakeBrowserWindow.instances = [];
  });

  it('registers a window-open handler that denies popups', () => {
    new PopupWindow(false);
    const created = FakeBrowserWindow.instances[0];
    expect(created.webContents.windowOpenHandler?.()).toEqual({ action: 'deny' });
  });

  it('prevents will-navigate', () => {
    new PopupWindow(false);
    const created = FakeBrowserWindow.instances[0];
    const preventDefault = vi.fn();
    for (const handler of created.webContents.willNavigateHandlers) {
      handler({ preventDefault });
    }
    expect(preventDefault).toHaveBeenCalled();
  });
});

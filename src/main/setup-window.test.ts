import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SetupWindow } from './setup-window';

// vi.mock(...) below is hoisted above these imports/declarations by vitest —
// wrapping the fakes in vi.hoisted() keeps them defined before that hoisted
// call runs, instead of hitting a TDZ ReferenceError.
const { FakeBrowserWindow } = vi.hoisted(() => {
  // Fake BrowserWindow: close() does NOT synchronously fire 'closed' (unlike
  // our own test doubles elsewhere) because the real Electron 'closed' event
  // is genuinely asynchronous relative to close() — that gap is exactly what
  // Important C's race depends on. Tests fire it manually via emitClosed().
  class FakeWebContents {
    windowOpenHandler: (() => { action: string }) | null = null;
    willNavigateHandlers: Array<(event: { preventDefault: () => void }) => void> = [];

    setWindowOpenHandler(handler: () => { action: string }): void {
      this.windowOpenHandler = handler;
    }

    on(event: string, cb: (event: { preventDefault: () => void }) => void): void {
      if (event === 'will-navigate') {
        this.willNavigateHandlers.push(cb);
      }
    }
  }

  class FakeBrowserWindow {
    static instances: FakeBrowserWindow[] = [];

    readonly webContents = new FakeWebContents();
    private closedListeners: Array<() => void> = [];
    focusCalls = 0;
    closeCalls = 0;

    constructor(public readonly opts: unknown) {
      FakeBrowserWindow.instances.push(this);
    }

    loadFile(): void {}

    focus(): void {
      this.focusCalls += 1;
    }

    close(): void {
      this.closeCalls += 1;
    }

    on(event: string, cb: () => void): void {
      if (event === 'closed') {
        this.closedListeners.push(cb);
      }
    }

    emitClosed(): void {
      for (const cb of this.closedListeners) cb();
    }
  }

  return { FakeBrowserWindow };
});

vi.mock('electron', () => ({ BrowserWindow: FakeBrowserWindow }));

describe('SetupWindow', () => {
  beforeEach(() => {
    FakeBrowserWindow.instances = [];
  });

  it('registers a window-open handler that denies popups', () => {
    const setup = new SetupWindow();
    setup.open('first-run');
    const created = FakeBrowserWindow.instances[0];
    expect(created.webContents.windowOpenHandler?.()).toEqual({ action: 'deny' });
  });

  it('prevents will-navigate', () => {
    const setup = new SetupWindow();
    setup.open('first-run');
    const created = FakeBrowserWindow.instances[0];
    const preventDefault = vi.fn();
    for (const handler of created.webContents.willNavigateHandlers) {
      handler({ preventDefault });
    }
    expect(preventDefault).toHaveBeenCalled();
  });

  it('does not orphan a second window opened while the first is still closing', () => {
    const setup = new SetupWindow();

    setup.open('first-run');
    const windowA = FakeBrowserWindow.instances[0];

    // «Готово» closes A. In real Electron, 'closed' has not fired yet at this
    // point — close() only requests the close.
    setup.close();
    expect(windowA.closeCalls).toBe(1);

    // Immediately after, tray → «Настройки». Because close() no longer nulls
    // this.window eagerly, open() still sees A as the current window and just
    // focuses it instead of creating an orphan-in-waiting B.
    setup.open('settings');
    expect(FakeBrowserWindow.instances).toHaveLength(1);
    expect(windowA.focusCalls).toBe(1);

    // A's 'closed' now actually fires. With the old code this unconditionally
    // nulled the shared field; here it must only clear it if the field still
    // points at A itself (a no-op in this particular sequence, but the guard
    // is what prevents the orphan when B *did* get created below).
    windowA.emitClosed();
    expect(setup.isOpen).toBe(false);

    // A genuinely fresh open() now creates a real new window.
    setup.open('settings');
    expect(FakeBrowserWindow.instances).toHaveLength(2);
  });

  it('a stale closed event for an old window does not clear a newer window reference', () => {
    const setup = new SetupWindow();

    setup.open('first-run');
    const windowA = FakeBrowserWindow.instances[0];
    setup.close();

    // A finally reports closed, clearing the field...
    windowA.emitClosed();
    // ...and a fresh open creates B.
    setup.open('settings');
    const windowB = FakeBrowserWindow.instances[1];
    expect(setup.browserWindow).toBe(windowB);

    // A stray, late 'closed' event from the already-cleared A must not touch
    // the reference to B.
    windowA.emitClosed();
    expect(setup.browserWindow).toBe(windowB);
    expect(setup.isOpen).toBe(true);
  });
});

export interface ShortcutApi {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
  isRegistered(accelerator: string): boolean;
}

export class HotkeyService {
  private applied: string | null = null;
  private handler: (() => void) | null = null;

  constructor(private readonly shortcuts: ShortcutApi) {}

  get current(): string | null {
    return this.applied;
  }

  test(accelerator: string): boolean {
    if (accelerator === this.applied) {
      return true;
    }
    const ok = this.shortcuts.register(accelerator, () => {});
    if (ok) {
      this.shortcuts.unregister(accelerator);
    }
    return ok;
  }

  apply(accelerator: string, handler: () => void): boolean {
    const previous = this.applied;
    const previousHandler = this.handler;

    if (previous !== null) {
      this.shortcuts.unregister(previous);
      this.applied = null;
      this.handler = null;
    }

    if (this.shortcuts.register(accelerator, handler)) {
      this.applied = accelerator;
      this.handler = handler;
      return true;
    }

    if (previous !== null && previousHandler !== null) {
      if (this.shortcuts.register(previous, previousHandler)) {
        this.applied = previous;
        this.handler = previousHandler;
      }
    }
    return false;
  }

  release(): void {
    if (this.applied !== null) {
      this.shortcuts.unregister(this.applied);
      this.applied = null;
      this.handler = null;
    }
  }
}

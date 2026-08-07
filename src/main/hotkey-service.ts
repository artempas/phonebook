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
    // globalShortcut.register бросает исключение на неразобранной комбинации
    // (см. hotkey-capture.component.ts), а не только возвращает false.
    // Необработанный throw здесь отклонил бы IPC-вызов tryHotkey вместо
    // возврата false, поэтому исход "не удалось" нормализуется в обоих
    // случаях одинаково.
    const ok = this.safeRegister(accelerator, () => {});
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

    if (this.safeRegister(accelerator, handler)) {
      this.applied = accelerator;
      this.handler = handler;
      return true;
    }

    if (previous !== null && previousHandler !== null) {
      if (this.safeRegister(previous, previousHandler)) {
        this.applied = previous;
        this.handler = previousHandler;
      }
    }
    return false;
  }

  // Оборачивает register(), которое может бросить исключение вместо возврата
  // false на неразобранной комбинации, и превращает throw в такой же false —
  // единственная точка, где это нужно перехватывать.
  private safeRegister(accelerator: string, callback: () => void): boolean {
    try {
      return this.shortcuts.register(accelerator, callback);
    } catch {
      return false;
    }
  }

  release(): void {
    if (this.applied !== null) {
      this.shortcuts.unregister(this.applied);
      this.applied = null;
      this.handler = null;
    }
  }
}

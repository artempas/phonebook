import { Component, EventEmitter, Input, Output, computed, signal } from '@angular/core';

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta']);

@Component({
  selector: 'app-hotkey-capture',
  standalone: true,
  template: `
    <button
      data-testid="hotkey-capture"
      type="button"
      class="capture"
      [class.recording]="recording()"
      (click)="startRecording()"
      (keydown)="onKeyDown($event)"
    >
      @if (recording()) {
        <span class="hint">Нажмите сочетание…</span>
      } @else if (value) {
        @for (key of keys(); track key) {
          <kbd>{{ key }}</kbd>
        }
      } @else {
        <span class="hint">Не назначено</span>
      }
    </button>
    @if (error()) {
      <div class="error">{{ error() }}</div>
    }
  `,
  styles: [
    `.capture {
       display: flex;
       align-items: center;
       gap: 5px;
       min-height: 33px;
       padding: 4px 8px;
       background: transparent;
       border: 0.5px solid var(--border);
       border-radius: 6px;
       cursor: default;
     }
     .capture.recording { border-color: var(--accent); }
     .hint { color: var(--text-3); font-size: 13px; padding: 0 4px; }
     kbd {
       background: var(--bg-focus);
       border: 0.5px solid var(--border);
       border-radius: 5px;
       padding: 4px 8px;
       font-family: ui-monospace, monospace;
       font-size: 13px;
       color: var(--text);
     }
     .error { color: #e24b4a; font-size: 13px; margin-top: 6px; }`,
  ],
})
export class HotkeyCaptureComponent {
  private readonly valueSignal = signal('');

  @Input()
  get value(): string {
    return this.valueSignal();
  }
  set value(value: string) {
    this.valueSignal.set(value);
  }

  @Output() valueChange = new EventEmitter<string>();
  // Родитель не заглядывает внутрь этого компонента: он и так уже знает, что
  // проба провалилась (это его событие, не наше внутреннее состояние), а
  // локальный error() здесь по дизайну пропадает при следующей записи —
  // родителю нужен отдельный сигнал, переживающий это исчезновение.
  @Output() probeFailed = new EventEmitter<void>();

  readonly recording = signal(false);
  readonly error = signal('');
  readonly keys = computed(() => (this.value ? this.value.split('+') : []));

  startRecording(): void {
    this.recording.set(true);
    this.error.set('');
  }

  async onKeyDown(event: KeyboardEvent): Promise<void> {
    if (!this.recording()) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();

    if (event.key === 'Escape') {
      this.recording.set(false);
      return;
    }
    if (MODIFIER_KEYS.has(event.key)) {
      return;
    }

    const accelerator = buildAccelerator(event);

    let available: boolean;
    try {
      available = await window.phonebook.tryHotkey(accelerator);
    } catch {
      // globalShortcut бросает на неразобранной комбинации. Без перехвата поле
      // навсегда осталось бы в режиме записи, без объяснения происходящего.
      this.recording.set(false);
      this.error.set(`Комбинация ${accelerator} не распознана`);
      this.probeFailed.emit();
      return;
    }
    this.recording.set(false);

    if (!available) {
      this.error.set(`Комбинация ${accelerator} недоступна — она занята системой или недоступна в этом окружении`);
      this.probeFailed.emit();
      return;
    }

    this.error.set('');
    this.value = accelerator;
    this.valueChange.emit(accelerator);
  }
}

export function buildAccelerator(event: KeyboardEvent): string {
  const parts: string[] = [];
  if (event.ctrlKey) parts.push('Ctrl');
  // Meta, а не Cmd: Electron понимает Meta на всех трёх платформах, а Cmd
  // осмыслен только на macOS и на Windows молча отбрасывается — тогда
  // зарегистрировалась бы комбинация уже той, что показана пользователю.
  if (event.metaKey) parts.push('Meta');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(normalizeKey(event));
  return parts.join('+');
}

// Словарь Electron не совпадает с event.key: стрелки у него Up/Down/Left/Right.
// Без перевода в accelerator уезжало бы ArrowUp, которое globalShortcut не
// разбирает.
const KEY_ALIASES: Record<string, string> = {
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Enter: 'Return',
  ' ': 'Space',
};

function normalizeKey(event: KeyboardEvent): string {
  if (event.code === 'Space') return 'Space';
  if (event.code.startsWith('Key')) return event.code.slice(3);
  if (event.code.startsWith('Digit')) return event.code.slice(5);
  const alias = KEY_ALIASES[event.key];
  if (alias) return alias;
  return event.key.length === 1 ? event.key.toUpperCase() : event.key;
}

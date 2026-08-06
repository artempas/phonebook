import { Component, EventEmitter, Input, Output, signal } from '@angular/core';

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
      {{ recording() ? 'Нажмите сочетание…' : (value || 'Не назначено') }}
    </button>
    @if (error()) {
      <div class="error">{{ error() }}</div>
    }
  `,
  styles: [
    `.capture { padding: 8px 12px; font-size: 14px; min-width: 220px; }
     .capture.recording { border-color: #4a7dff; }
     .error { color: #c62828; font-size: 13px; margin-top: 4px; }`,
  ],
})
export class HotkeyCaptureComponent {
  @Input() value = '';
  @Output() valueChange = new EventEmitter<string>();

  readonly recording = signal(false);
  readonly error = signal('');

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
    const available = await window.phonebook.tryHotkey(accelerator);
    this.recording.set(false);

    if (!available) {
      this.error.set(`Комбинация ${accelerator} недоступна — она занята системой или недоступна в этом окружении`);
      return;
    }

    this.error.set('');
    this.value = accelerator;
    this.valueChange.emit(accelerator);
  }
}

function buildAccelerator(event: KeyboardEvent): string {
  const parts: string[] = [];
  if (event.ctrlKey) parts.push('Ctrl');
  if (event.metaKey) parts.push('Cmd');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(normalizeKey(event));
  return parts.join('+');
}

function normalizeKey(event: KeyboardEvent): string {
  if (event.code === 'Space') return 'Space';
  if (event.code.startsWith('Key')) return event.code.slice(3);
  if (event.code.startsWith('Digit')) return event.code.slice(5);
  return event.key.length === 1 ? event.key.toUpperCase() : event.key;
}

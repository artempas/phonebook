import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HotkeyCaptureComponent } from './hotkey-capture.component';
import type { SetupMode } from '../../shared/ipc';

@Component({
  selector: 'app-setup-form',
  standalone: true,
  imports: [CommonModule, HotkeyCaptureComponent],
  templateUrl: './setup-form.component.html',
  styleUrl: './setup-form.component.css',
})
export class SetupFormComponent implements OnInit {
  readonly mode = signal<SetupMode>('first-run');
  // Пустые начальные значения, а не значения по умолчанию из shared:
  // настоящие приезжают из getSettings() в ngOnInit, а до этого кнопка
  // «Готово» и так заблокирована пустым хоткеем.
  readonly hotkey = signal('');
  readonly autostart = signal(true);
  readonly sourcePath = signal('');
  readonly fileStatus = signal('');
  readonly error = signal('');

  readonly canSubmit = computed(() => this.sourcePath().length > 0 && this.hotkey().length > 0);

  async ngOnInit(): Promise<void> {
    this.mode.set(await window.phonebook.getSetupMode());
    const settings = await window.phonebook.getSettings();
    this.hotkey.set(settings.hotkey);
    this.autostart.set(settings.autostart);
    this.sourcePath.set(settings.sourcePath);
    if (settings.sourcePath.length > 0) {
      const contacts = await window.phonebook.getContacts();
      this.fileStatus.set(`${fileNameOf(settings.sourcePath)} — контактов: ${contacts.length}`);
    }
  }

  async pickFile(): Promise<void> {
    const result = await window.phonebook.pickSourceFile();
    if (!result.ok) {
      this.error.set(result.error);
      return;
    }
    this.error.set('');
    this.sourcePath.set(result.sourcePath);
    this.fileStatus.set(`${result.fileName} — контактов: ${result.contactCount}`);
  }

  async reimport(): Promise<void> {
    const result = await window.phonebook.reimport();
    if (!result.ok) {
      this.error.set(result.error);
      return;
    }
    this.error.set('');
    this.fileStatus.set(`${result.fileName} — контактов: ${result.contactCount}`);
  }

  onHotkeyChange(accelerator: string): void {
    this.hotkey.set(accelerator);
  }

  onAutostartChange(checked: boolean): void {
    this.autostart.set(checked);
  }

  async submit(): Promise<void> {
    const result = await window.phonebook.saveSettings({
      hotkey: this.hotkey(),
      autostart: this.autostart(),
      sourcePath: this.sourcePath(),
    });
    if (!result.ok) {
      this.error.set(result.error);
      return;
    }
    window.phonebook.hide();
  }
}

function fileNameOf(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1];
}

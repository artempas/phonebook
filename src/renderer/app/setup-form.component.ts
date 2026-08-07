import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HotkeyCaptureComponent } from './hotkey-capture.component';
import { canSubmitSetup } from './setup-form.logic';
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
  // Выставляется только успешным pickFile() в этом сеансе — см.
  // setup-form.logic.ts про то, зачем это отдельно от sourcePath().
  readonly sourcePickedThisSession = signal(false);
  // Постоянный (не пропадающий на следующей попытке записи) флаг: проба
  // хоткея провалилась настолько, что похоже на принципиальную недоступность
  // globalShortcut в этом окружении (Wayland и т.п.), а не просто на занятую
  // комбинацию.
  readonly hotkeyUnavailable = signal(false);

  readonly canSubmit = computed(() =>
    canSubmitSetup({
      mode: this.mode(),
      hotkey: this.hotkey(),
      sourcePath: this.sourcePath(),
      sourcePickedThisSession: this.sourcePickedThisSession(),
    })
  );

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
    this.sourcePickedThisSession.set(true);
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
    // Успешная проба доказывает, что globalShortcut в этом окружении вообще
    // работает — прежнее предупреждение про принципиальную недоступность
    // (Wayland и т.п.) больше не относится к делу.
    this.hotkeyUnavailable.set(false);
  }

  onProbeFailed(): void {
    this.hotkeyUnavailable.set(true);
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
    // Окно настроек закрывает main (см. ipc-handlers.ts: saveSettings вызывает
    // setup.close() при result.ok) — это единственный владелец закрытия.
    // Повторный hide() отсюда бил бы по уже уничтоженному webContents этого же
    // окна и ошибочно закрывал бы окно поиска для любого нераспознанного
    // отправителя (см. Minor G).
  }
}

function fileNameOf(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1];
}

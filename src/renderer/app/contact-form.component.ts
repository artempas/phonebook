import { Component, computed, signal, type OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ComboboxComponent } from './combobox.component';
import { ContactStore } from './contact-store';
import { metaSegments, primaryPhone } from './contact-display';
import {
  departmentOptions,
  divisionOptions,
  matchingContactsByName,
  phoneLabelOptions,
} from './contact-options';
import { normalizeContactDraft, validateContactDraft } from '../../shared/contact-draft';
import type { ContactDraft, Phone } from '../../shared/contact';

@Component({
  selector: 'app-contact-form',
  standalone: true,
  imports: [CommonModule, ComboboxComponent],
  templateUrl: './contact-form.component.html',
  styleUrl: './contact-form.component.css',
})
export class ContactFormComponent implements OnInit {
  private readonly store = new ContactStore(window.phonebook);
  private readonly contacts = signal(this.store.contacts);

  readonly fullName = signal('');
  readonly position = signal('');
  readonly division = signal('');
  readonly department = signal('');
  // Одна пустая строка есть всегда: телефон — самое частое, ради чего контакт
  // и заводят, и отдельное нажатие «Добавить телефон» для первого номера было
  // бы лишним. Пустые строки при сохранении отбрасываются (normalizeContactDraft).
  readonly phones = signal<Phone[]>([{ label: '', number: '' }]);
  readonly error = signal('');
  readonly saving = signal(false);

  readonly divisions = computed(() => divisionOptions(this.contacts()));
  readonly departments = computed(() => departmentOptions(this.contacts(), this.division()));
  readonly phoneLabels = computed(() => phoneLabelOptions(this.contacts()));
  // Похожие по ФИО контакты — предупреждение о возможном дубле, не запрет:
  // однофамильцы существуют, и решение оставляем за пользователем.
  readonly nameMatches = computed(() => matchingContactsByName(this.contacts(), this.fullName()));

  readonly metaSegments = metaSegments;
  readonly primaryPhone = primaryPhone;

  readonly draft = computed<ContactDraft>(() =>
    normalizeContactDraft({
      fullName: this.fullName(),
      position: this.position(),
      division: this.division(),
      department: this.department(),
      phones: this.phones(),
    })
  );

  readonly canSubmit = computed(() => !this.saving() && validateContactDraft(this.draft()) === null);

  async ngOnInit(): Promise<void> {
    // Имя, набранное в панели поиска, приезжает вместе с окном: контакт чаще
    // всего заводят сразу после того, как его не нашли.
    this.fullName.set(await window.phonebook.getContactFormName());

    await this.store.load();
    this.contacts.set(this.store.contacts);
    // Переимпорт может случиться, пока окно открыто: подсказки должны
    // относиться к текущей книге, а не к той, что была на момент открытия.
    this.store.subscribe((contacts) => this.contacts.set(contacts));
  }

  onPhoneChange(index: number, patch: Partial<Phone>): void {
    this.phones.update((phones) =>
      phones.map((phone, i) => (i === index ? { ...phone, ...patch } : phone))
    );
  }

  addPhone(): void {
    this.phones.update((phones) => [...phones, { label: '', number: '' }]);
  }

  removePhone(index: number): void {
    // Последняя строка не удаляется, а очищается: форма без единого поля для
    // телефона выглядела бы сломанной.
    this.phones.update((phones) =>
      phones.length === 1 ? [{ label: '', number: '' }] : phones.filter((_, i) => i !== index)
    );
  }

  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.cancel();
    }
  }

  cancel(): void {
    window.phonebook.hide();
  }

  async submit(): Promise<void> {
    if (!this.canSubmit()) {
      return;
    }
    // Пока запрос в полёте, повторное нажатие Enter не должно завести второй
    // такой же контакт: окно закрывает main, и до этого момента форма остаётся
    // на экране и принимает нажатия.
    this.saving.set(true);
    try {
      const result = await window.phonebook.addContact(this.draft());
      if (!result.ok) {
        this.error.set(result.error);
        return;
      }
      this.error.set('');
      // Окно закрывает main после успешного addContact — тот же владелец
      // закрытия, что и у окна настроек (см. ipc-handlers.ts).
    } finally {
      this.saving.set(false);
    }
  }
}

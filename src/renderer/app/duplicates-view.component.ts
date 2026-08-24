import { Component, signal, type OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { metaSegments, primaryPhone } from './contact-display';
import type { DuplicateContactPair } from '../../shared/duplicate-contacts';

/**
 * Окно, которое main открывает после импорта, если среди свежих контактов
 * нашлись однофамильцы уже заведённых вручную (см. findManualDuplicates в
 * shared). Чисто информационное: приложение не умеет ни редактировать, ни
 * удалять уже существующие контакты, поэтому решение — оставить обе записи,
 * убрать одну из них в исходном .xlsx или как-то ещё — остаётся за
 * пользователем.
 */
@Component({
  selector: 'app-duplicates-view',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './duplicates-view.component.html',
  styleUrl: './duplicates-view.component.css',
})
export class DuplicatesViewComponent implements OnInit {
  readonly pairs = signal<DuplicateContactPair[]>([]);

  readonly metaSegments = metaSegments;
  readonly primaryPhone = primaryPhone;

  async ngOnInit(): Promise<void> {
    this.pairs.set(await window.phonebook.getImportDuplicates());
  }

  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    }
  }

  close(): void {
    window.phonebook.hide();
  }
}

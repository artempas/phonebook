import {
  Component,
  ElementRef,
  Injector,
  ViewChild,
  afterNextRender,
  computed,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ContactStore } from './contact-store';
import { HighlightComponent } from './highlight.component';
import { nextFocusIndex, retainFocusIndex } from './focus-navigation';
import { search, type FieldMatch, type RankedContact } from '../search/search.service';
import { metaSegments, primaryPhone, type MetaSegment } from './contact-display';

const PAGE_SIZE = 50;

@Component({
  selector: 'app-search-panel',
  standalone: true,
  imports: [CommonModule, HighlightComponent],
  templateUrl: './search-panel.component.html',
  styleUrl: './search-panel.component.css',
})
export class SearchPanelComponent implements OnInit {
  // static: true — queryInput is read synchronously in ngOnInit() (via
  // focusAndSelect()) before change detection would otherwise resolve a
  // dynamic ViewChild; without it, focusAndSelect() could silently no-op on
  // an unresolved view child on the very first show.
  @ViewChild('queryInput', { static: true }) queryInput!: ElementRef<HTMLInputElement>;
  @ViewChild('resultList') resultList!: ElementRef<HTMLElement>;

  private readonly store = new ContactStore(window.phonebook);
  private readonly injector = inject(Injector);
  private textSelected = false;

  readonly query = signal('');
  readonly results = signal<RankedContact[]>([]);
  readonly focusedIndex = signal(-1);
  readonly renderLimit = signal(PAGE_SIZE);

  readonly visibleResults = computed(() => this.results().slice(0, this.renderLimit()));

  async ngOnInit(): Promise<void> {
    await this.store.load();
    this.store.subscribe(() => this.rerunQuery(true));
    this.rerunQuery(false);

    window.phonebook.onFocusAndSelect(() => this.focusAndSelect());

    // Первый показ окна происходит раньше, чем этот обработчик подписался:
    // сообщение из main до нас не доходит, поэтому фокусируемся сами.
    this.focusAndSelect();
  }

  onQueryInput(value: string): void {
    this.query.set(value);
    this.textSelected = false;
    this.rerunQuery(false);
  }

  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      window.phonebook.hide();
      return;
    }

    // Ctrl/Cmd+N — «нужного человека в книге нет». Набранный запрос уходит в
    // форму как заготовка Ф.И.О.: чаще всего именно его и вводили.
    //
    // event.code, а не event.key: code — физическая клавиша независимо от
    // раскладки (та же клавиша, что печатает 'n' на латинице, на кириллице
    // печатает 'т'), а event.key отражает именно то, что раскладка печатает.
    // Сравнение по event.key срабатывало бы только на английской раскладке —
    // ровно как buildAccelerator в hotkey-capture.component.ts по той же
    // причине читает event.code, а не event.key, для буквенных клавиш.
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyN') {
      event.preventDefault();
      this.createContact();
      return;
    }

    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }

    event.preventDefault();

    if (this.textSelected) {
      this.textSelected = false;
      const input = this.queryInput.nativeElement;
      const end = input.value.length;
      input.setSelectionRange(end, end);
    }

    const direction = event.key === 'ArrowDown' ? 1 : -1;
    const next = nextFocusIndex(this.focusedIndex(), direction, this.results().length);
    this.focusedIndex.set(next);
    this.ensureRendered(next);

    // afterNextRender, а не queueMicrotask: под zone.js обход микрозадач
    // происходит ДО тика обнаружения изменений, поэтому прокрутка смотрела бы на
    // предыдущий кадр. Ровно на том нажатии, что переходит границу отрисованной
    // порции, нужной строки в DOM ещё нет — и её бы не прокрутили.
    afterNextRender(() => this.scrollFocusedIntoView(), { injector: this.injector });
  }

  rangesFor(result: RankedContact, field: FieldMatch['field']): FieldMatch[] {
    return result.matches.filter((match) => match.field === field);
  }

  segmentsFor(result: RankedContact): MetaSegment[] {
    return metaSegments(result.contact);
  }

  numberFor(result: RankedContact): string | null {
    return primaryPhone(result.contact);
  }

  onRowClick(index: number): void {
    this.focusedIndex.set(index);
  }

  createContact(): void {
    window.phonebook.openContactForm(this.query());
  }

  onListScroll(event: Event): void {
    const el = event.target as HTMLElement;
    const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 100;
    if (nearBottom && this.renderLimit() < this.results().length) {
      this.renderLimit.set(this.renderLimit() + PAGE_SIZE);
    }
  }

  private focusAndSelect(): void {
    const input = this.queryInput?.nativeElement;
    if (!input) return;
    input.focus();
    input.select();
    this.textSelected = true;
  }

  private rerunQuery(retainFocus: boolean): void {
    const previousId = retainFocus ? (this.results()[this.focusedIndex()]?.contact.id ?? null) : null;
    const results = search(this.store.contacts, this.query());
    this.results.set(results);
    this.renderLimit.set(PAGE_SIZE);
    const index = retainFocus ? retainFocusIndex(previousId, results) : results.length > 0 ? 0 : -1;
    this.focusedIndex.set(index);
    this.ensureRendered(index);
  }

  private ensureRendered(index: number): void {
    if (index >= this.renderLimit()) {
      this.renderLimit.set(Math.ceil((index + 1) / PAGE_SIZE) * PAGE_SIZE);
    }
  }

  private scrollFocusedIntoView(): void {
    const list = this.resultList?.nativeElement;
    const focused = list?.querySelector('.focused');
    focused?.scrollIntoView({ block: 'nearest' });
  }
}

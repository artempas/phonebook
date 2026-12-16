import {
  Component,
  ElementRef,
  HostListener,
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
import {
  formFromContact,
  formToContact,
  formValidationError,
  withAddedPhone,
  withField,
  withPhone,
  withRemovedPhone,
  type ContactForm,
  type EditableField,
} from './contact-form.logic';
import type { Contact, Phone } from '../../shared/contact';

const PAGE_SIZE = 50;
// Меню действий позиционируется фиксированно поверх списка: внутри
// прокручиваемого .results абсолютное меню обрезалось бы у нижней строки.
const MENU_WIDTH = 148;
const MENU_HEIGHT = 78;

interface ContactMenu {
  id: string;
  top: number;
  left: number;
}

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
  // Форма появляется и исчезает по @if, поэтому static здесь невозможен:
  // ссылка нужна только после ближайшей отрисовки, а не синхронно.
  @ViewChild('editName') editName?: ElementRef<HTMLInputElement>;
  @ViewChild('deleteConfirm') deleteConfirm?: ElementRef<HTMLButtonElement>;
  @ViewChild('menuFirst') menuFirst?: ElementRef<HTMLButtonElement>;

  private readonly store = new ContactStore(window.phonebook);
  private readonly injector = inject(Injector);
  private textSelected = false;

  readonly query = signal('');
  readonly results = signal<RankedContact[]>([]);
  readonly focusedIndex = signal(-1);
  readonly renderLimit = signal(PAGE_SIZE);

  readonly editing = signal<ContactForm | null>(null);
  readonly editorError = signal('');
  readonly deletingId = signal<string | null>(null);
  readonly actionError = signal('');
  readonly menu = signal<ContactMenu | null>(null);

  readonly visibleResults = computed(() => this.results().slice(0, this.renderLimit()));

  async ngOnInit(): Promise<void> {
    await this.store.load();
    this.store.subscribe(() => {
      const editingId = this.editing()?.id;
      // Реимпорт мог убрать контакт, который сейчас правят: держать форму
      // поверх исчезнувшей записи бессмысленно, а сохранение вернуло бы
      // «Контакт не найден».
      if (editingId && !this.store.contacts.some((contact) => contact.id === editingId)) {
        this.editing.set(null);
        this.editorError.set('');
        this.focusQueryAtEnd();
      }
      const deletingId = this.deletingId();
      if (deletingId && !this.store.contacts.some((contact) => contact.id === deletingId)) {
        this.deletingId.set(null);
      }
      this.rerunQuery(true);
    });
    this.rerunQuery(false);

    window.phonebook.onFocusAndSelect(() => this.focusAndSelect());

    // Первый показ окна происходит раньше, чем этот обработчик подписался:
    // сообщение из main до нас не доходит, поэтому фокусируемся сами.
    this.focusAndSelect();
  }

  onQueryInput(value: string): void {
    this.query.set(value);
    this.textSelected = false;
    this.menu.set(null);
    this.rerunQuery(false);
  }

  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      // Открытое меню — это промежуточный слой: Esc убирает только его.
      if (this.menu()) {
        this.menu.set(null);
        this.focusQueryAtEnd();
        return;
      }
      if (this.editing()) {
        this.cancelEdit();
        return;
      }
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

    if (event.key === 'Enter') {
      if (this.editing()) {
        return;
      }
      const contact = this.results()[this.focusedIndex()]?.contact;
      if (contact) {
        event.preventDefault();
        this.beginEdit(contact);
      }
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

  onEditorKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.cancelEdit();
    }
  }

  // Escape нажали, когда фокус не в поле запроса и не в форме: например, на
  // кнопке меню. Закрываем меню, а если его нет — прячем панель.
  @HostListener('document:keydown', ['$event'])
  onDocumentKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.defaultPrevented) {
      return;
    }
    if (this.menu()) {
      event.preventDefault();
      this.menu.set(null);
      this.focusQueryAtEnd();
      return;
    }
    if (this.editing()) {
      return;
    }
    if (document.activeElement !== this.queryInput?.nativeElement) {
      event.preventDefault();
      window.phonebook.hide();
    }
  }

  // Клик мимо меню закрывает его. pointerdown, а не click: меню исчезает до
  // того, как клик по строке успевает развернуть её.
  @HostListener('document:pointerdown', ['$event'])
  onDocumentPointerDown(event: PointerEvent): void {
    if (!this.menu()) {
      return;
    }
    const target = event.target as Element | null;
    if (target?.closest('[data-contact-menu]')) {
      return;
    }
    this.menu.set(null);
    if (target !== this.queryInput?.nativeElement) {
      // Пункт меню, на котором был фокус, исчез вместе с меню: возвращаем
      // фокус в запрос, иначе стрелки перестанут работать.
      this.focusQueryAtEnd();
    }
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
    // Меню позиционировано в координатах окна; после прокрутки якорь уехал
    // бы из-под него.
    this.menu.set(null);
    const el = event.target as HTMLElement;
    const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 100;
    if (nearBottom && this.renderLimit() < this.results().length) {
      this.renderLimit.set(this.renderLimit() + PAGE_SIZE);
    }
  }

  // --- Меню действий -----------------------------------------------------

  toggleMenu(id: string, event: Event): void {
    event.stopPropagation();
    if (this.menu()?.id === id) {
      this.menu.set(null);
      this.focusQueryAtEnd();
      return;
    }

    const anchor = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const left = Math.max(
      8,
      Math.min(anchor.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8)
    );
    const below = anchor.bottom + 4;
    const top =
      below + MENU_HEIGHT <= window.innerHeight - 8
        ? below
        : Math.max(8, anchor.top - MENU_HEIGHT - 4);

    this.actionError.set('');
    this.deletingId.set(null);
    this.menu.set({ id, top, left });
    // Фокус в первый пункт: меню можно пройти стрелками, а Enter и Escape
    // работают без мыши.
    afterNextRender(() => this.menuFirst?.nativeElement.focus(), { injector: this.injector });
  }

  onMenuKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Tab') {
      return;
    }
    event.preventDefault();
    if (event.key === 'Tab') {
      this.menu.set(null);
      this.focusQueryAtEnd();
      return;
    }

    const container = event.currentTarget as HTMLElement;
    const items = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const next = current === -1 ? 0 : (current + delta + items.length) % items.length;
    items[next]?.focus();
  }

  // --- Правка контакта ---------------------------------------------------

  beginEdit(contact: Contact, event?: Event): void {
    event?.stopPropagation();
    this.menu.set(null);
    this.deletingId.set(null);
    this.editorError.set('');
    this.actionError.set('');
    this.editing.set(formFromContact(contact));

    // Фокус в первое поле — после отрисовки формы: до неё ViewChild ещё пуст.
    afterNextRender(
      () => {
        const input = this.editName?.nativeElement;
        if (input) {
          input.focus();
          input.setSelectionRange(input.value.length, input.value.length);
        }
      },
      { injector: this.injector }
    );
  }

  cancelEdit(): void {
    this.editing.set(null);
    this.editorError.set('');
    this.focusQueryAtEnd();
  }

  setField(field: EditableField, value: string): void {
    const form = this.editing();
    if (form) {
      this.editing.set(withField(form, field, value));
    }
  }

  setPhone(index: number, field: keyof Phone, value: string): void {
    const form = this.editing();
    if (form) {
      this.editing.set(withPhone(form, index, field, value));
    }
  }

  addPhone(): void {
    const form = this.editing();
    if (form) {
      this.editing.set(withAddedPhone(form));
    }
  }

  removePhone(index: number): void {
    const form = this.editing();
    if (form) {
      this.editing.set(withRemovedPhone(form, index));
    }
  }

  async saveEdit(): Promise<void> {
    const form = this.editing();
    if (!form) {
      return;
    }

    const error = formValidationError(form);
    if (error) {
      this.editorError.set(error);
      return;
    }

    const result = await window.phonebook.updateContact(formToContact(form));
    if (!result.ok) {
      this.editorError.set(result.error);
      return;
    }
    this.editing.set(null);
    this.editorError.set('');
    this.focusQueryAtEnd();
  }

  // --- Удаление контакта -------------------------------------------------

  requestDelete(id: string, event?: Event): void {
    event?.stopPropagation();
    this.menu.set(null);
    this.actionError.set('');
    this.deletingId.set(id);
    // Нажатая кнопка исчезает вместе с блоком действий, поэтому фокус
    // переносится на кнопку подтверждения: Enter сразу удаляет, Escape
    // отменяет. Без переноса фокус провалился бы в body.
    afterNextRender(
      () => {
        this.deleteConfirm?.nativeElement.focus();
      },
      { injector: this.injector }
    );
  }

  cancelDelete(event?: Event): void {
    event?.stopPropagation();
    this.deletingId.set(null);
    this.focusQueryAtEnd();
  }

  async confirmDelete(id: string, event?: Event): Promise<void> {
    event?.stopPropagation();
    // Блок подтверждения убираем до ожидания IPC: иначе второй быстрый клик
    // отправил бы второе удаление и после успешного первого показал бы
    // «Контакт не найден» поверх уже удалённой строки.
    this.deletingId.set(null);
    const result = await window.phonebook.deleteContact(id);
    this.actionError.set(result.ok ? '' : result.error);
    // Кнопка подтверждения исчезнет вместе со строкой, и фокус упал бы в
    // body: стрелки перестали бы работать до щелчка по полю запроса.
    this.focusQueryAtEnd();
  }

  private focusQueryAtEnd(): void {
    const input = this.queryInput?.nativeElement;
    if (!input) return;
    input.focus();
    const end = input.value.length;
    input.setSelectionRange(end, end);
    this.textSelected = false;
  }

  private focusAndSelect(): void {
    // Пока открыта форма, фокус принадлежит ей: показ окна по хоткею не должен
    // выдёргивать курсор из поля, которое пользователь уже начал заполнять.
    if (this.editing()) {
      return;
    }
    this.menu.set(null);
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
    // Контакт мог исчезнуть из книги (удалили или переимпортировали) —
    // меню над несуществующей строкой держать незачем.
    const openMenu = this.menu();
    if (openMenu && !results.some((result) => result.contact.id === openMenu.id)) {
      this.menu.set(null);
    }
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

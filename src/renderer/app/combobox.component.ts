import { Component, EventEmitter, Input, Output, computed, signal } from '@angular/core';
import { filterOptions } from './contact-options';
import { nextFocusIndex } from './focus-navigation';

/**
 * Поле с подсказками из уже существующих значений, но со свободным вводом:
 * любое напечатанное значение уходит наружу как есть, независимо от списка.
 * Именно поэтому здесь не `<select>` — он не позволил бы завести подразделение,
 * которого в книге ещё нет.
 *
 * Собственный список, а не `<input list>` с `<datalist>`: нативный выпадающий
 * список не открыть с клавиатуры и не оформить под остальное окно, а показать
 * подсказки нужно в том числе на пустом поле — когда подсказывать не по чему.
 */
@Component({
  selector: 'app-combobox',
  standalone: true,
  template: `
    <div class="combobox">
      <input
        [attr.data-testid]="testId"
        type="text"
        autocomplete="off"
        [value]="value"
        [placeholder]="placeholder"
        (input)="onInput($any($event.target).value)"
        (focus)="openList()"
        (blur)="closeList()"
        (keydown)="onKeyDown($event)"
      />
      @if (options.length > 0) {
        <button
          type="button"
          class="toggle"
          tabindex="-1"
          aria-label="Показать подсказки"
          (mousedown)="$event.preventDefault(); toggleList()"
        >
          ▾
        </button>
      }
      @if (listOpen() && visible().length > 0) {
        <ul class="options" [attr.data-testid]="testId ? testId + '-options' : null">
          @for (option of visible(); track option; let i = $index) {
            <li
              class="option"
              [class.active]="i === activeIndex()"
              (mousedown)="$event.preventDefault(); choose(option)"
            >
              {{ option }}
            </li>
          }
        </ul>
      }
    </div>
  `,
  styles: [
    `.combobox { position: relative; display: flex; }
     input {
       flex: 1;
       min-width: 0;
       padding: 7px 26px 7px 9px;
       background: transparent;
       border: 0.5px solid var(--border);
       border-radius: 6px;
       color: var(--text);
       font-family: inherit;
       font-size: 13px;
       outline: none;
     }
     input:focus { border-color: var(--accent); }
     input::placeholder { color: var(--text-3); }
     .toggle {
       position: absolute;
       top: 0;
       right: 0;
       height: 100%;
       padding: 0 7px;
       background: transparent;
       border: none;
       color: var(--text-3);
       font-size: 11px;
       cursor: default;
     }
     .options {
       position: absolute;
       top: calc(100% + 3px);
       left: 0;
       right: 0;
       z-index: 2;
       max-height: 168px;
       overflow-y: auto;
       margin: 0;
       padding: 4px 0;
       list-style: none;
       background: var(--bg);
       border: 0.5px solid var(--border);
       border-radius: 6px;
       box-shadow: 0 8px 20px rgba(0, 0, 0, 0.18);
       scrollbar-width: thin;
       scrollbar-color: var(--rail) transparent;
     }
     .option {
       padding: 6px 10px;
       font-size: 13px;
       color: var(--text);
       cursor: default;
       white-space: nowrap;
       overflow: hidden;
       text-overflow: ellipsis;
     }
     .option.active { background: var(--bg-focus); }`,
  ],
})
export class ComboboxComponent {
  // Значения @Input-ов держатся в сигналах: список подсказок пересчитывается
  // из обоих сразу, а computed() не видит обычные поля класса.
  private readonly valueSignal = signal('');
  private readonly optionsSignal = signal<string[]>([]);

  @Input()
  get value(): string {
    return this.valueSignal();
  }
  set value(value: string) {
    this.valueSignal.set(value);
  }

  @Input()
  get options(): string[] {
    return this.optionsSignal();
  }
  set options(options: string[]) {
    this.optionsSignal.set(options);
  }

  @Input() placeholder = '';
  @Input() testId = '';

  @Output() valueChange = new EventEmitter<string>();

  readonly listOpen = signal(false);
  readonly activeIndex = signal(-1);

  readonly visible = computed(() => filterOptions(this.optionsSignal(), this.valueSignal()));

  onInput(value: string): void {
    this.value = value;
    // Набранный текст — уже готовый ответ, даже если он не совпадает ни с одной
    // подсказкой: поле свободного ввода.
    this.valueChange.emit(value);
    this.listOpen.set(true);
    this.activeIndex.set(-1);
  }

  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const count = this.visible().length;
      if (count === 0) {
        return;
      }
      event.preventDefault();
      this.listOpen.set(true);
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      this.activeIndex.set(nextFocusIndex(this.activeIndex(), direction, count));
      return;
    }

    if (event.key === 'Enter' && this.listOpen() && this.activeIndex() >= 0) {
      // Подсказка выбрана — это ответ на Enter целиком: без preventDefault
      // форма ушла бы на отправку тем же нажатием.
      event.preventDefault();
      this.choose(this.visible()[this.activeIndex()]);
      return;
    }

    if (event.key === 'Escape' && this.listOpen()) {
      // Список закрывается, окно — нет: событие не должно дойти до формы,
      // которая по Escape закрывает всё окно нового контакта.
      event.preventDefault();
      event.stopPropagation();
      this.closeList();
    }
  }

  openList(): void {
    this.listOpen.set(true);
    this.activeIndex.set(-1);
  }

  toggleList(): void {
    if (this.listOpen()) {
      this.closeList();
      return;
    }
    this.openList();
  }

  closeList(): void {
    this.listOpen.set(false);
    this.activeIndex.set(-1);
  }

  choose(option: string): void {
    this.value = option;
    this.valueChange.emit(option);
    this.closeList();
  }
}

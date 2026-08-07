import { Component, Input, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';

interface Piece {
  text: string;
  hit: boolean;
}

@Component({
  selector: 'app-highlight',
  standalone: true,
  imports: [CommonModule],
  template: `@for (piece of pieces(); track $index) {
    @if (piece.hit) {
      <mark data-testid="highlight">{{ piece.text }}</mark>
    } @else {
      {{ piece.text }}
    }
  }`,
  styles: [`mark { background: var(--hl-bg); color: var(--hl-text); border-radius: 3px; padding: 0 2px; }`],
})
export class HighlightComponent {
  private readonly textValue = signal('');
  private readonly rangeValues = signal<{ start: number; end: number }[]>([]);

  @Input({ required: true }) set text(value: string) {
    this.textValue.set(value);
  }

  @Input() set ranges(value: { start: number; end: number }[]) {
    this.rangeValues.set(value);
  }

  readonly pieces = computed<Piece[]>(() => {
    const text = this.textValue();
    const ranges = [...this.rangeValues()].sort((a, b) => a.start - b.start);
    const pieces: Piece[] = [];
    let cursor = 0;

    for (const range of ranges) {
      const start = Math.max(cursor, Math.min(range.start, text.length));
      const end = Math.max(start, Math.min(range.end, text.length));
      if (start > cursor) {
        pieces.push({ text: text.slice(cursor, start), hit: false });
      }
      if (end > start) {
        pieces.push({ text: text.slice(start, end), hit: true });
      }
      cursor = end;
    }

    if (cursor < text.length) {
      pieces.push({ text: text.slice(cursor), hit: false });
    }
    return pieces;
  });
}

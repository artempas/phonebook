import { describe, it, expect } from 'vitest';
import {
  departmentOptions,
  divisionOptions,
  filterOptions,
  phoneLabelOptions,
} from './contact-options';
import type { Contact } from '../../shared/contact';

function contact(division: string, department: string, phones: Contact['phones'] = []): Contact {
  return { id: `${division}/${department}`, fullName: 'Кто-то', position: '', division, department, phones };
}

const BOOK: Contact[] = [
  contact('Административная дирекция', 'Бухгалтерия', [{ label: 'Внутренний', number: '1' }]),
  contact('Административная дирекция', 'Бухгалтерия'),
  contact('Дирекция по разработке', 'Отдел бэкенда', [{ label: 'мобильный', number: '2' }]),
  contact('Дирекция по разработке', 'Отдел фронтенда'),
  contact('', ''),
];

describe('divisionOptions', () => {
  it('lists non-empty divisions once each, alphabetically', () => {
    expect(divisionOptions(BOOK)).toEqual([
      'Административная дирекция',
      'Дирекция по разработке',
    ]);
  });
});

describe('departmentOptions', () => {
  it('lists every department when no division is chosen', () => {
    expect(departmentOptions(BOOK, '')).toEqual(['Бухгалтерия', 'Отдел бэкенда', 'Отдел фронтенда']);
  });

  it('puts the departments of the chosen division first but keeps the others', () => {
    expect(departmentOptions(BOOK, 'Дирекция по разработке')).toEqual([
      'Отдел бэкенда',
      'Отдел фронтенда',
      'Бухгалтерия',
    ]);
  });

  it('keeps every department when the division is brand new', () => {
    // Иначе новое подразделение оставило бы список пустым и спрятало все
    // существующие отделы.
    expect(departmentOptions(BOOK, 'Дирекция по чему-то новому')).toEqual([
      'Бухгалтерия',
      'Отдел бэкенда',
      'Отдел фронтенда',
    ]);
  });
});

describe('phoneLabelOptions', () => {
  it('mixes the labels found in the book with the usual ones, without duplicates', () => {
    const options = phoneLabelOptions(BOOK);
    expect(options).toContain('Внутренний');
    expect(options).toContain('Факс');
    // «мобильный» из книги и «Мобильный» из запасного списка — одна подпись.
    expect(options.filter((label) => label.toLowerCase() === 'мобильный')).toHaveLength(1);
  });

  it('still suggests the usual labels for an empty book', () => {
    expect(phoneLabelOptions([])).toEqual([
      'Внутренний',
      'Городской',
      'Мобильный',
      'Телефон',
      'Факс',
    ]);
  });
});

describe('filterOptions', () => {
  it('returns everything for an empty query', () => {
    expect(filterOptions(['Бухгалтерия'], '  ')).toEqual(['Бухгалтерия']);
  });

  it('matches case-insensitively, on substrings, and treats ё as е', () => {
    expect(filterOptions(['Бухгалтерия', 'Отдел бэкенда'], 'ОТДЕЛ')).toEqual(['Отдел бэкенда']);
    expect(filterOptions(['Королёвский отдел'], 'королевск')).toEqual(['Королёвский отдел']);
  });
});

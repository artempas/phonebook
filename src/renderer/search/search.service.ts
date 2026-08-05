import type { Contact } from '../../shared/contact';

export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(query: string): string[] {
  const normalized = normalizeText(query);
  return normalized.length === 0 ? [] : normalized.split(' ');
}

export interface FieldMatchResult {
  tier: 1 | 2 | 3;
  start: number;
  end: number;
}

// Только посимвольные замены, без схлопывания пробелов и без trim: длина
// строки не меняется, поэтому start/end остаются валидными индексами в
// ИСХОДНОМ значении поля — по ним UI подсвечивает совпадение. Заменить это
// на normalizeText нельзя: он меняет длину и сдвинет подсветку.
function fieldNormalize(value: string): string {
  return value.toLowerCase().replace(/ё/g, 'е');
}

function findWordStart(normField: string, needle: string): { start: number; end: number } | null {
  const wordRegex = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = wordRegex.exec(normField))) {
    const word = match[0];
    if (word.startsWith(needle)) {
      return { start: match.index, end: match.index + needle.length };
    }
  }
  return null;
}

function findWordStartWithOneSkip(
  normField: string,
  needle: string
): { start: number; end: number } | null {
  const wordRegex = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = wordRegex.exec(normField))) {
    const word = match[0];
    for (let i = 0; i < word.length; i++) {
      const variant = word.slice(0, i) + word.slice(i + 1);
      if (variant.startsWith(needle)) {
        // Совпавшая часть исходного слова на один символ длиннее запроса —
        // пропущенная буква входит в подсветку.
        const matchedLength = Math.min(needle.length + 1, word.length);
        return { start: match.index, end: match.index + matchedLength };
      }
    }
  }
  return null;
}

export function matchTier(token: string, fieldValue: string): FieldMatchResult | null {
  if (token.length === 0 || fieldValue.length === 0) {
    return null;
  }
  const normField = fieldNormalize(fieldValue);
  const normToken = fieldNormalize(token);

  const wordStart = findWordStart(normField, normToken);
  if (wordStart) {
    return { tier: 3, start: wordStart.start, end: wordStart.end };
  }

  const substringIndex = normField.indexOf(normToken);
  if (substringIndex !== -1) {
    return { tier: 2, start: substringIndex, end: substringIndex + normToken.length };
  }

  if (normToken.length >= 2) {
    const fuzzy = findWordStartWithOneSkip(normField, normToken);
    if (fuzzy) {
      return { tier: 1, start: fuzzy.start, end: fuzzy.end };
    }
  }

  return null;
}

type SearchableField = 'fullName' | 'position' | 'division' | 'department';

const FIELD_WEIGHTS: Record<SearchableField, number> = {
  fullName: 100,
  position: 10,
  division: 5,
  department: 5,
};

// Выводим список полей из FIELD_WEIGHTS, а не дублируем его отдельным массивом:
// FIELD_WEIGHTS обязан быть исчерпывающим по типу SearchableField, поэтому поле,
// забытое здесь, стало бы молча неучаствующим в поиске при чистой типизации.
const SEARCHABLE_FIELDS = Object.keys(FIELD_WEIGHTS) as SearchableField[];

export interface FieldMatch {
  field: SearchableField;
  start: number;
  end: number;
}

// Merges overlapping match ranges within the same field. When multiple tokens hit
// the same word (e.g., 'иванов иван' both matching 'Иванов'), we get nested intervals
// that confuse UI highlighting. This normalizes them to non-overlapping spans,
// accepting that secondary occurrences of a field stay unhighlighted.
function mergeFieldMatches(matches: FieldMatch[]): FieldMatch[] {
  const merged: FieldMatch[] = [];
  const sorted = [...matches].sort((a, b) => a.field.localeCompare(b.field) || a.start - b.start);

  for (const match of sorted) {
    const last = merged[merged.length - 1];
    if (last && last.field === match.field && match.start <= last.end) {
      last.end = Math.max(last.end, match.end);
    } else {
      merged.push({ ...match });
    }
  }
  return merged;
}

export interface RankedContact {
  contact: Contact;
  score: number;
  matches: FieldMatch[];
}

export function search(contacts: Contact[], query: string): RankedContact[] {
  const tokens = tokenize(query);

  if (tokens.length === 0) {
    return [...contacts]
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'ru'))
      .map((contact) => ({ contact, score: 0, matches: [] }));
  }

  const ranked: RankedContact[] = [];

  for (const contact of contacts) {
    let totalScore = 0;
    const matches: FieldMatch[] = [];
    let allTokensMatched = true;

    for (const token of tokens) {
      let bestScore = 0;
      let bestMatch: FieldMatch | null = null;

      for (const field of SEARCHABLE_FIELDS) {
        const result = matchTier(token, contact[field]);
        if (!result) continue;
        const score = result.tier * FIELD_WEIGHTS[field];
        if (score > bestScore) {
          bestScore = score;
          bestMatch = { field, start: result.start, end: result.end };
        }
      }

      if (!bestMatch) {
        allTokensMatched = false;
        break;
      }

      totalScore += bestScore;
      matches.push(bestMatch);
    }

    if (allTokensMatched) {
      ranked.push({ contact, score: totalScore, matches: mergeFieldMatches(matches) });
    }
  }

  ranked.sort(
    (a, b) => b.score - a.score || a.contact.fullName.localeCompare(b.contact.fullName, 'ru')
  );
  return ranked;
}

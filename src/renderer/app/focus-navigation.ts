import type { RankedContact } from '../search/search.service';

export function nextFocusIndex(current: number, direction: 1 | -1, total: number): number {
  if (total === 0) {
    return -1;
  }
  const next = current + direction;
  if (next < 0) return 0;
  if (next > total - 1) return total - 1;
  return next;
}

export function retainFocusIndex(previousId: string | null, results: RankedContact[]): number {
  if (results.length === 0) {
    return -1;
  }
  if (previousId === null) {
    return 0;
  }
  const index = results.findIndex((r) => r.contact.id === previousId);
  return index === -1 ? 0 : index;
}
